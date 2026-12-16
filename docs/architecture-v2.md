# Clerk architecture v2: reliable compute for Free and Pro, own machines for "Your machine"

Status: proposal, 2026-12-16. Replaces "trinity does everything".

> **Budget decision (2026-12-16):** no Cloudflare spending for now; compute runs on Google Cloud
> free credits. Section 7 is the plan for this budget and takes precedence over sections 2.3–2.5,
> 4 and 6 where they differ.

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


## 7. Plan for the current budget: Cloudflare free plan + Google Cloud credits

### 7.1 What changes

| Part | Earlier proposal | Under this budget |
|---|---|---|
| Worker, Dispatcher, D1, KV | Cloudflare, Workers Paid ($5) | **Cloudflare free plan** (no change to code); watch the limits in 7.4 |
| Fetch nodes | small GCP VMs | **same: small GCP VMs, paid by credits** |
| Transcription | Workers AI | **Workers AI free allowance first (≈214 min/day), then our own GPU on Cloud Run (credits)** |
| Blocked sites (YouTube audio, Instagram) | residential proxy | **no proxy:** captions first, yt-dlp PO token plugin, then fail over to trinity (home IP) |

### 7.2 The setup

```
 Cloudflare free plan (unchanged): Worker + Dispatcher + D1 + KV
        │ WebSocket (outbound from each node)
        ├──────────────► gcp-fetch-1  e2-medium, us-central1-a   ┐ regional managed
        ├──────────────► gcp-fetch-2  e2-medium, us-central1-b   ┘ instance group (credits)
        └──────────────► trinity (home IP, GPU) when online: fallback for blocked sites
                               │
   audio ───────────────────────┴──► 1) Workers AI Whisper, free daily allowance
                                     2) Cloud Run "clerk-stt": L4 GPU, scale to zero (credits)
                                     3) CPU Whisper "small" on the VM (last resort, slower)
```

- **Fetch VMs:** 2 × `e2-medium` (2 vCPU, 4 GB) in two zones of one region, from the container image,
  with auto-healing and rolling updates (2.2). `e2-medium` instead of `e2-small` leaves room for the
  CPU Whisper fallback. One VM can serve today's traffic; the second removes the single point of failure.
- **Transcription chain** (node 1.4): try Workers AI with the free allowance; on a quota or error answer,
  send the audio to Cloud Run `clerk-stt` (the existing `whisper_worker.py` behind a small HTTP server,
  `large-v3-turbo` on an L4, minimum instances 0, IAM-authenticated with the VMs' service account);
  if that fails too, run `small` int8 on the VM's CPU.
- **Cloud Run GPU cost model:** billed per second only while an instance runs, scaling to zero when idle
  (about $0.0001867/s for the L4, plus the instance's vCPU and memory). A cold start adds about 5 s plus
  the model load, so the first request after an idle period is slower. A 1-minute reel takes a few
  seconds of GPU time.
- **trinity:** stays connected as a third node. The Dispatcher sends a job back to it when a GCP node
  answers LOGIN_REQUIRED (blocked by the platform), so home-IP fetching remains available without a
  paid proxy while trinity is online.

### 7.3 Monthly credit use (list prices, check in the GCP pricing calculator before starting)

| Item | Estimate |
|---|---|
| 2 × e2-medium, always on, 2 × 20 GB disk | ≈ $50–55 |
| Cloud Run L4 for STT beyond the Workers AI allowance | ≈ $0–10 at today's volume |
| Artifact Registry (image), network egress (text + audio to Workers AI) | ≈ $1–3 |
| **Total from credits** | **≈ $55–70 a month** |
| Cloudflare | **$0** (free plan) |

To stretch credits: run one `e2-medium` plus trinity until real traffic starts (≈ $27/month),
and add the second VM before the first public post.

### 7.4 Cloudflare free-plan limits to watch (no spending)

| Limit | What hits it first | Plan when near it |
|---|---|---|
| KV: 1,000 writes a day | OAuth sign-ins and token refreshes (access tokens last 1 day) | lengthen the access-token TTL; at a few hundred daily users, move OAuth storage off KV or upgrade then |
| Workers: 100,000 requests a day | traffic and crawlers | the 30 s `/status` cache and abuse limits already reduce it |
| Workers AI: 10,000 neurons a day | STT minutes beyond ≈214/day | handled: the chain moves to Cloud Run on credits |
| CPU 10 ms per request | heavy pages | measured fine so far; watch Workers Logs for CPU-limit errors |

The `/admin` dashboard should show today's KV writes and Workers AI use next to the other numbers.

### 7.5 Steps for this budget

| Step | Work | Needs from Harshil |
|---|---|---|
| 1 | Node 1.4: STT chain (Workers AI → Cloud Run → CPU), `/healthz`, image build | a Cloudflare API token limited to Workers AI (free) |
| 2 | Terraform or gcloud script: image in Artifact Registry, instance group with 1 VM, Cloud Run `clerk-stt` | a GCP project with credits and a service account key (as an environment secret) |
| 3 | Run a day of tests by site from the GCP IP; add the PO token plugin; route LOGIN_REQUIRED to trinity | none |
| 4 | Second VM in another zone; alerts by email (Cloud Monitoring uptime check on `/status`) | an alert email address |
| 5 | discomp "Your machine" (PR #1 with the review fixes) | none |

### 7.6 Questions that decide the sizes

1. How much credit is there, and when does it expire? (A typical new-account credit is $300 for 90
   days, which would cover this plan for about 4 months at the one-VM start, but not past its end date.)
2. Which region? `us-central1` has L4 GPUs on Cloud Run; `asia-south1` (Mumbai) is closer to you,
   but check that Cloud Run GPUs are offered there before choosing it.
