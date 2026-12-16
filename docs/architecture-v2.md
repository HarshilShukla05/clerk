# Clerk architecture v2: reliable compute for Free and Pro, own machines for "Your machine"

Status: proposal, 2026-12-16. Replaces "trinity does everything".

## 1. Why change

On 2026-12-15 and 2026-12-16, every new video failed for hours because trinity, the only fetch node,
went offline. Cached videos kept working. A home PC can sleep, lose its internet or be switched off,
so it cannot be the only path for paying users.

Measured facts that shape the design:

| Fact | Evidence |
|---|---|
| The service (Cloudflare Worker, Dispatcher, D1) stayed up during the outages. | Cached videos kept working; `/status` answered. |
| The weak link is the single node. | Request log: every fresh request failed while trinity was unreachable. |
| Data-center IPs get bot checks from YouTube and blocks from Instagram. | From a cloud machine: YouTube audio hit "Sign in to confirm you're not a bot"; Instagram sometimes answered "blocked". yt-dlp documents PO tokens and IP reputation for this. |
| Speech-to-text does not need our own GPU. | Workers AI runs `whisper-large-v3-turbo` (the model trinity runs) at about $0.0005 per audio minute; the free allowance is 10,000 neurons a day, about 214 audio minutes. |
| A GPU VM always on is expensive for our traffic. | T4: about $0.35/h on demand, about $0.16/h Spot (can be taken away at any time), plus the VM. |

Conclusion: split the job in two and give each part the right home.

1. **Fetch** (read the post, get captions or audio). Needs a trusted network path to the platforms,
   and must always be up. Light on CPU.
2. **Transcribe** (Whisper). Heavy, but a commodity. Serverless, pay per audio minute, scales by itself.

## 2. Target design

```
 Claude / Codex / Clerk app / iPhone Shortcut
                 │ HTTPS (OAuth or API key)
                 ▼
 ┌─────────────────────── Cloudflare (unchanged core) ───────────────────────┐
 │ Worker: auth, limits, cache (D1), routing by plan                          │
 │ Dispatcher (Durable Object): queues, merges, picks a node, fails over      │
 └───────┬──────────────────────────────┬─────────────────────────┬──────────┘
         │ WebSocket (outbound from node)│                         │ HTTPS job API
         ▼                               ▼                         ▼
  Clerk fleet (Free + Pro)        trinity (bonus, home IP)   discomp (Your machine)
  2+ small VMs on GCP,            used when online; fast     one-shot job per video on
  2 zones, container image        GPU path for its own jobs  the user's own machine;
         │                                                    only that user's links
         │ blocked sites only
         ▼
  egress proxy (residential), per site
         │
  Captions → done.   Audio → Workers AI Whisper (from the node) → segments back
```

### 2.1 Routing by plan

| Plan | Where the work runs | Limits |
|---|---|---|
| Free | Clerk fleet | 25 a month, 10 min, normal priority |
| Pro (paid) | Clerk fleet, priority lane in the Dispatcher | higher monthly count, 3 h, priority |
| Your machine (lifetime free) | the user's own machine through discomp; Clerk fleet only as a counted fallback | no monthly count on own machine |

The Dispatcher gets two lanes (Pro first, Free second) in the existing waiting line.
Own-machine jobs never enter the shared fleet and never enter the shared cache (as in PR #1).

### 2.2 Fetch nodes on GCP (the change that fixes reliability)

- **Same node code** as today (`src/fetchnode.ts`), in the container image from `image/Dockerfile`,
  with `STT_PROVIDER=workers-ai` and no GPU.
- **Machines:** 2 × `e2-small` (2 vCPU burst, 2 GB) in a regional managed instance group across
  2 zones. One machine can carry the current load; two mean one can fail or update.
  Start the free tier way: 1 × `e2-micro` (always-free in us-west1, us-central1 or us-east1) plus
  trinity, then add the second machine when traffic needs it.
- **Health:** the instance group restarts a machine that fails its health check (the node exposes
  `/healthz`: connected to the Dispatcher and pong seen in the last 60 s). The Dispatcher already
  drops a node with no ping for 65 s and fails a job over to another node.
- **Updates:** a new image tag rolls out one machine at a time (`max-unavailable=0`), so a deploy
  never takes the fleet down. yt-dlp is updated daily inside the running container (as today) and the
  image is rebuilt weekly.
- **Scale:** scale on the Dispatcher's waiting line (export `queued` and `busy/capacity` from
  `/status` to a Cloud Monitoring custom metric). One `e2-small` handles about 3 fetches at once.

### 2.3 Transcription

- **Default: Workers AI `whisper-large-v3-turbo`.** The node sends the 16 kHz mono MP3 parts (5 min
  each) straight to the Workers AI REST API with a token scoped to Workers AI only, and returns the
  segments over its WebSocket. No R2 bucket and no audio through the Worker.
  Cost: about $0.0005 per audio minute after the daily free allowance.
- **trinity and own machines:** keep local GPU Whisper (already built). Faster on trinity, free.
- **Fallback if Workers AI quality or limits are not enough:** Cloud Run with an L4 GPU, scale to
  zero, billed per second (about $0.0001867/s, about $0.67/h while busy). Not needed at today's volume.

### 2.4 The network problem (YouTube, Instagram)

Data-center IPs get bot checks. Options, cheapest first:

1. **Captions first** (already): most YouTube videos with captions work from a data center.
2. **yt-dlp PO token provider** (`bgutil-ytdlp-pot-provider`) in the image for YouTube.
3. **Per-site egress proxy** (already supported: `PROXY_SITES`, `PROXY_URL`): send only YouTube audio
   and Instagram through a residential proxy. Typical price is a few dollars per GB; a 1-minute reel is
   about 1–2 MB, so about $1–3 per 1,000 reels on these sites.
4. trinity and own machines keep their home IPs and need none of this.

This must be measured before launch: run the fleet image on one GCP machine for a day of real
traffic, record success by site, and enable the proxy only for the sites that fail.

### 2.5 Cloudflare plan

The free plan allows 1,000 KV writes a day, used by OAuth sign-ins and token refreshes, which limits
active users to a few hundred a day. Move to **Workers Paid ($5/month)** before promotion: higher KV,
D1 and request limits, longer CPU time, Durable Object headroom.

## 3. Reliability targets and how each is met

| Failure | Today | v2 |
|---|---|---|
| trinity offline | all new videos fail | fleet serves; trinity is optional |
| one VM dies | n/a | other zone serves; instance group replaces it |
| Worker deploy | jobs dropped (fixed in #13, #14) | same fixes; rolling node updates |
| platform blocks the IP | fail | per-site proxy; failover to trinity |
| Workers AI outage | n/a | fall back to the node's CPU Whisper (`small` int8), slower |
| Dispatcher reset | retried once (#11) | same |

Alerts (today only on the dashboard): send an email or a push when `nodesOnline` is below 1 for 2
minutes, or when service errors pass 25% over 15 minutes (the rule already computed in `/admin`).

## 4. Cost estimate (monthly, list prices, check before buying)

| Item | Start (today's traffic) | Growth (~30k reels/month) |
|---|---|---|
| Fetch VMs | $0 (e2-micro free tier) + trinity | 2 × e2-small ≈ $25 |
| Workers AI Whisper | $0 (≈214 min/day free) | ≈ $15 (30k min) |
| Residential proxy (YouTube audio, Instagram) | $0–5 | ≈ $30–90 |
| Cloudflare Workers Paid | $5 | $5 + usage |
| **Total** | **≈ $5–10** | **≈ $75–135** |

For comparison, one T4 GPU VM running all the time is about $115/month on Spot (and can be taken away
at any time) or about $390/month on demand, and it would still sit behind data-center IPs.

## 5. Plan

| Step | Work | Result |
|---|---|---|
| 1 | Node: `STT_PROVIDER=workers-ai` (REST, scoped token), `/healthz`, image build in CI | any CPU machine is a full node |
| 2 | One GCP `e2-micro` (free tier) running the image, connected as `gcp-1` | always-on node next to trinity |
| 3 | Measure success by site for a day; turn on the proxy only where needed | known, fixed failure rates |
| 4 | Dispatcher: Pro lane, `/status` queue metrics, alerts | paid users first; we hear about outages |
| 5 | Workers Paid; second VM in another zone (instance group, rolling updates) | no single point of failure |
| 6 | discomp "Your machine" (PR #1 plus the review points) | lifetime-free users on their own compute |

## 6. What I need from Harshil

1. **GCP access** for this work: a project and a service account with Compute Admin on that project
   only, added as an environment secret (never in chat). This session cannot reach the GCP account now.
2. **Budget OK** for: Workers Paid ($5/month) now; a residential proxy only if step 3 shows it is needed.
3. **Workers AI token**: a Cloudflare API token scoped to "Workers AI: Read/Run" only, for the nodes.
