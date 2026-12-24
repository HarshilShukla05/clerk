# Clerk hosted service (Cloudflare)

The public version of Clerk. Users add one connector URL to Claude, ChatGPT, Codex or any MCP client,
sign in with Google, and paste video links. The transcript comes back into the chat.

## How it works

```
MCP client ──OAuth + /mcp──▶ Worker (this folder) ──▶ R2 cache hit? return it
                                │
                                ├─▶ Dispatcher (Durable Object) ──WebSocket──▶ fetch node(s) on home IPs
                                │        (least-loaded node, failover, merges same-video requests)
                                │
                                └─▶ Workers AI Whisper (audio parts, 4 at a time) ──▶ R2 + D1
```

- **Worker**: OAuth 2.1 server (dynamic client registration, PKCE), Google sign-in, the MCP tools
  (`src/mcp.ts`), the REST API, website pages, `/status`, `/admin`.
- **BatchRunner** (Durable Object): runs profile and multi-link requests in the background.
  See [profile transcripts](../docs/profile-transcripts.md).
- **Fetch nodes** (`../src/fetchnode.ts`): run yt-dlp on a home network, because video sites block
  data-center IPs. A node connects out to the Worker, so it needs no open port. Captions go back as
  text. A node with a GPU and `LOCAL_STT=1` transcribes audio itself while at most one job waits.
  Otherwise, or if its Whisper worker fails, audio goes up in 5-minute parts for Workers AI.
- **Storage**: D1 (users, monthly usage, request log), R2 (`t/` transcripts, `tmp/` audio parts),
  KV (OAuth grants, too-long cache).

## Deploy (Cloudflare free plan)

Everything here fits the Workers Free plan. No card is needed:

- Transcripts and usage are in D1 (5 GB free). R2 is not used.
- Speech-to-text runs on fetch nodes with a GPU (`LOCAL_STT=1`). Without R2 the service does not transcribe audio itself.
- Access tokens last 1 day, so refreshes stay under KV's free limit of 1,000 writes a day.

Free-plan limits to watch: 100,000 requests a day, 10 ms CPU per request, 1,000 KV writes a day
(about 200 new sign-ins a day). `/status` and Workers Logs show when you get near them.

### Change these first

`wrangler.jsonc` holds the settings of clerk.discomp.cloud. They are not secret, but they point at
that service, so replace them with yours before you deploy:

| In `wrangler.jsonc` | Set it to |
|---|---|
| `routes`, `workers_dev` | Your domain. Or delete `routes` and set `workers_dev` to `true` |
| `vars.PUBLIC_URL` | Your public URL, with no `/` at the end |
| `vars.OAUTH_CLIENT_ID` | Your Google OAuth client ID |
| `kv_namespaces[0].id`, `d1_databases[0].database_id` | The IDs from the commands below |
| `vars.MONITORED_NODE` | The `NODE_ID` of your main fetch node |
| `vars.UNAVAILABLE_SITES` | Sites your nodes cannot reach, or `""` |
| `vars.DISCOMP_IMAGE` | Delete it, unless you offer jobs on users' Discomp machines |

The website is also written for clerk.discomp.cloud. Replace `SITE` and the author details in
`src/seo.ts`, the URLs and text in `design/landing/index.html`, and the privacy policy and terms in
`src/pages.ts`: those describe how the original service handles data, not yours.

### Create the storage and deploy

```bash
cd cloud && npm ci
export CLOUDFLARE_API_TOKEN=...          # token with Workers Scripts, D1 and Workers KV edit rights
npx wrangler kv namespace create OAUTH_KV          # put the id in wrangler.jsonc
npx wrangler d1 create clerk                       # put the id in wrangler.jsonc
npx wrangler d1 migrations apply clerk --remote
```

Optional, for overflow speech-to-text on Cloudflare (R2 needs a card on file, Workers AI gives
10,000 free neurons a day, about 210 audio minutes): create the `clerk-store` bucket, add a
lifecycle rule that deletes `tmp/` after 1 day, and uncomment `r2_buckets` in `wrangler.jsonc`.

Then set the secrets:

| Secret | Value |
|---|---|
| `OAUTH_CLIENT_SECRET` (and the `OAUTH_CLIENT_ID` var in `wrangler.jsonc`) | Google Cloud console → OAuth client (Web). Redirect URIs: `<PUBLIC_URL>/oauth/google/callback` and `<PUBLIC_URL>/auth/google/callback` |
| `ADMIN_EMAILS` | Google emails that may open `/admin`, comma-separated |
| `SESSION_SECRET` | `openssl rand -hex 32` |
| `NODE_TOKEN` | `openssl rand -hex 32`. Fetch nodes use the same value. |
| `DODO_API_KEY`, `DODO_WEBHOOK_SECRET`, `DODO_PRODUCT_ID` | Later, for paid plans |

```bash
npx wrangler secret put SESSION_SECRET     # repeat for each secret
npx wrangler deploy
```

## Run a fetch node

On a machine with a home internet connection, Node 22, ffmpeg and yt-dlp:

```bash
npm ci && npm run build
CLERK_URL=https://<your worker> NODE_TOKEN=<same token> NODE_ID=home-1 NODE_CAPACITY=3 node dist/fetchnode.js
```

Optional: `YTDLP_PROXY` (route downloads through a proxy), `YTDLP_COOKIES` (a cookies.txt file),
`LOCAL_STT=1` (NVIDIA GPU: transcribe on the node while its queue is short, else Workers AI does it.
See `docs/gpu-loadtest-trinity.md`: a GTX 1650 does about 8.5 one-minute reels per minute).
Run it as a systemd service so it restarts. `/status` shows how many nodes are online.

## Test locally

```bash
node test/fake-google.mjs &                          # fake Google sign-in on :8899
npx wrangler d1 migrations apply clerk --local -c wrangler.test.jsonc
npx wrangler dev --local -c wrangler.test.jsonc &    # first: cp .dev.vars.test .dev.vars (fake values only)
(cd .. && CLERK_URL=http://127.0.0.1:8787 NODE_TOKEN=local-node-token-abcdef NODE_ID=test-node node dist/fetchnode.js &)
npm test                                             # unit tests
URLS="https://streamable.com/moo=>whisper" MERGE_URL="https://streamable.com/moo?m=1" npm run test:e2e
node test/blackhole-node.mjs &                       # a node that drops jobs: proves failover
# Profile and multi-link batches (docs/profile-transcripts.md), with a fake node as the only node:
node test/fake-list-node.mjs & PROFILE=1 npm run test:e2e
```

### Share app regression checks

Use Node 22.13+ or Node 24 for the SQLite-backed tests. From `cloud/`, install dependencies, apply the local migrations and start fake Google and the test Worker as shown above. Run these tests with no other fetch node attached to the local Worker. The browser test provides its own WebSocket node and a fresh fake account.

```bash
npm run check
npm test
npx playwright install chromium
npm run test:share
python3 -B ../scripts/test_local_whisper.py
```

Set `CHROMIUM_PATH` to use an existing Chromium executable. The browser test uses a mobile viewport, the local Worker and a simulated outgoing share menu. Follow the [Android device and release checks](../docs/backlog.md) for the actual Instagram chooser, trinity, historical quota review and monitoring.

The same test checks passage search, source links, the contents of TXT/Markdown/SRT/VTT
downloads, recent-result search and removal, old text-only history, and storage failures.
It verifies that these operations do not send another transcript request or use quota.
Set `CLERK_ARTIFACT_DIR` to an existing directory to save a workspace screenshot.
Use `--local` to keep the test Worker's optional AI binding from requesting a remote
Cloudflare session. The fake node supplies synthetic speech; the test uses no live videos.
