# Transcript workspace: first release

Owner: Codex. Item: reuse completed transcripts in the web app.
Status: implemented and locally verified in PR #29. Production deployment is blocked
by missing Cloudflare authentication.

## Evidence and priority

Reviewed main at `eb0144a` and open work on 2026-12-24.

- `cloud/src/app-client.ts` saves up to 20 transcripts in this browser. Each recent
  item has Copy only. It drops segments and source metadata when it saves a result.
- `cloud/src/api.ts` returns plain text and metadata, but omits the segments that
  already exist in the transcript. The MCP client can already search segments.
- The web result has Copy only. A researcher must move the whole text elsewhere to
  find a passage. A creator cannot download a subtitle file from the web app.
- Profile and link batches already exist in MCP and REST. A web batch interface is
  a later candidate, after this smaller release proves useful.
- Open PRs #23 and #28 own monitoring and source discovery. This release does not
  claim their items. Open issues #5–#10 still need the recorded release checks.

These are workflow gaps, not proof of customer demand. There is no measured
conversion, retention or revenue baseline in this review. Public competitor pages
for Tactiq, YouTubeToTranscript and Descript returned HTTP 403. They supply no
verified feature or price evidence here.
The connected GSC Wizard account also refused research reads because it has no
active subscription. No Search Console figures were available for this review.

Rank these changes by reuse of existing data, clear user value, low operating cost
and testable scope. Do not add an LLM call to produce output the transcript already
contains. Do not change pricing, quotas, storage retention or platform access.

## Cards

### 1. Find the exact moment

For researchers who need a specific quote: search the current transcript, show
matching passages and their existing timestamps, and open the source. YouTube
timestamp links seek to the passage. Other sites link to the original video.

Acceptance: literal case-insensitive search; safe rendering of source text; no new
API call, fetch job or quota use; no invented timing for text-only history.

Hypothesis: more completed transcripts become useful research. Evaluate passage
search and source-link use in user sessions before adding semantic search.

### 2. Take the transcript to work

For creators and researchers: download TXT, Markdown, SRT or VTT from an existing
result. Markdown includes the title and source. Subtitle formats use existing cues.

Acceptance: Unicode text survives; valid millisecond timecodes; missing or invalid
timing disables subtitle export; filenames cannot supply paths; no network request
or quota use. No timing is reconstructed.

Hypothesis: exports help users finish a task and return for their next video.
Evaluate useful export requests and repeat usage before adding integrations.

### 3. Reuse your research

For repeat users: reopen, search and remove recent transcripts. Keep the existing
20-item browser-local store, retain timing for new results and read old text-only
items. State clearly that these results are saved on this browser.

Acceptance: reopening and copying do not fetch or charge; search covers title and
text; removal persists; an empty result is not shown; storage failures leave the
current result usable and explain that it was not saved.

Hypothesis: reopening saved work increases useful return visits. No financial uplift
is claimed. Observe repeat use before building a cloud-synced library.

## Verification and release

Run the root, Worker and Python checks from CONTRIBUTING.md. Extend the browser
regression with a local Worker, fake sign-in and synthetic speech fixtures. Check
mobile widths, downloads, restored results, failure states and unchanged quota.

Build the deploy bundle. Publish to the existing Clerk Worker only with configured
Cloudflare access, then verify the public app and status routes. Report deployment
as blocked if access is absent. Keep live video and device checks separate from
synthetic regression results.

## Results on 2026-12-24

| Check | Result |
| --- | --- |
| `npm test` at the repo root | 13 passed |
| `cd cloud && npm run check && npm test` | TypeScript passed; 140 tests passed |
| `python3 -B scripts/test_local_whisper.py` | 6 passed |
| `CHROMIUM_PATH=/usr/bin/chromium npm run test:share` in `cloud` | Passed with local Worker, fake Google and synthetic node results |
| `npx wrangler deploy --dry-run` in `cloud` | Passed; production bundle built |
| Production deployment and live smoke test | Not run: `wrangler whoami` reports unauthenticated |

Browser checks include widths 320, 390, 768 and 1280; actual downloaded file contents;
phrases across cues; retained timing after reload; literal markup; old history;
history read/write/remove failures; and unchanged transcript requests and usage.

The first browser run was interrupted by a source edit that reloaded the local
Worker and disconnected the fake node. Logs showed a subsequent 503. The stable
run reached an existing developer-guide assertion: it clicked the last example,
which is now a batch command. The test now selects the single-video example by its
endpoint. It retains the command, key-placeholder and clipboard assertions. The
full suite then passed.

No schema, billing, quota, authentication, fetch node or Discomp changes are needed.
The API includes cues only with `include_segments: true`; existing JSON and plain
text callers retain their response shape. History remains device-local, as before.
An unavailable or invalid cue disables subtitle exports for that result. No
missing timing is estimated.

## Continue the release

The branch is `feat/transcript-workspace`. The PR is
https://github.com/HarshilShukla05/clerk/pull/29.

Configure Cloudflare deployment access in the Cloud environment's secret settings;
do not put credentials in a chat, issue or file in the repo. The current GitHub
connection returned 403 when listing Actions-secret metadata, so that route could
not be verified either. After the PR is merged, update the checkout to the merged
revision and run `cd /workspace/clerk/cloud && npx wrangler whoami`, then
`npx wrangler deploy` for the existing Worker. Verify `/app`, `/developers/api` and
`/status`, then a signed-in transcript, search, download and reopen. Record the
deployed revision and results. Do not call the dry run a deployment.

Next candidate: expose the existing creator and multi-link batch APIs in the web
app with progress and partial results. Validate demand for that workflow before
adding scheduled ingestion, new AI summaries or payment commitments.
