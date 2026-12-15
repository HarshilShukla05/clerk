# Release 1 checklist (merge claude/gpu-loadtest into main, deploy from main)

Results from 2026-12-15. "Live" means https://clerk.discomp.cloud with the trinity node.

## Technical: automated

| Check | Result |
|---|---|
| Root TypeScript check and build (fetch node) | pass |
| Worker TypeScript check | pass |
| Worker unit tests | 24 of 24 pass |
| Extractor coverage (`scripts/check_extractors.py`): every supported site has a yt-dlp extractor | pass (21 patterns, 26 sites) |
| Local end-to-end: OAuth DCR, consent page, PKCE token, refresh, 401 on a bad token | pass |
| Local end-to-end: tools listed, account status, unsupported site refused, private address refused | pass |
| Local end-to-end: captions path and cache hit (20 ms vs 1645 ms) | pass |
| Merge: requests for one new video share one fetch | pass (3 requests, 1 job; also proven earlier) |
| Queue: two new videos on a one-slot node run one after the other | pass |
| Abuse limits: sign-in 429 after 20 a minute (local), app registrations stop at 300 a day | pass |

## Technical: live

| Check | Result |
|---|---|
| Page, characters, favicon, share image, privacy, terms, status | 200 |
| `/mcp` without a token | 401 with `WWW-Authenticate` resource metadata |
| `/admin` without sign-in | 404 |
| Node connect and upload without the node token | 401 |
| OAuth metadata: issuer clerk.discomp.cloud, PKCE S256, registration endpoint | pass |
| HTTP | 301 to HTTPS (zone "Always Use HTTPS" on for all of discomp.cloud, plus a Worker redirect); HSTS one year |
| Page CSP: one inline script by hash, Cloudflare Web Analytics allowed, no console errors | pass at 1440 px and 375 px |
| "N nodes online" badge | "Live for Claude · 1 node online" |
| trinity node: GPU Whisper `large-v3-turbo` on CUDA, int8_float16 | ready |

## Product: platforms (live, through the connector)

| Platform | Result |
|---|---|
| Instagram reel | works (Whisper on trinity) |
| YouTube video | works (captions) |
| YouTube Short | works (Whisper) |
| X video | works (captions) |
| LinkedIn video | works (captions) |
| Apple Podcasts | works; most episodes are longer than Free's 10 minutes and get TOO_LONG |
| Facebook | asked for a login on the tested public video; listed with a caveat only |
| TikTok | trinity (India) cannot connect to TikTok; refused at once with a clear message; off the page |

## Product: checks for Harshil (need a real Claude account)

1. claude.ai → Settings → Connectors → Add custom connector → `https://clerk.discomp.cloud/mcp`.
2. Connect → consent page → Google → back in Claude with the connector on.
3. In a new chat, paste an Instagram reel link and ask for a summary. Expect the transcript in about 15 s.
4. Paste the same link again. Expect an instant answer.
5. Ask Claude "what is my Clerk account status". Expect your email, plan and count.
6. Open https://clerk.discomp.cloud/account and https://clerk.discomp.cloud/admin while signed in.
7. On a phone, open the page, tap "Copy URL", and read it top to bottom.
8. Share a link of the page in a chat app and check the preview image.

## Known limits at release

- One node (trinity, GTX 1650). About 8 reels a minute of speech-to-text; 3 jobs at once, 20 waiting.
- Cloudflare free plan: 100k requests a day, KV 1,000 writes a day (about a few hundred sign-ins or token refreshes a day).
- Payments (Pro) not built; the page says "coming soon".
- TikTok needs a proxy on the node (task open; the WARP setup on trinity needs Harshil's approval).

## Release steps (after the product checks pass)

1. Open a pull request from claude/gpu-loadtest to main and merge it.
2. Deploy the Worker from main (`cd cloud && npx wrangler deploy`).
3. Point trinity's node at main (node-setup `update` step).
4. Tag `v1.0.0`.
