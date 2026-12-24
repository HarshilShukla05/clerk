# Transcript workspace: first release

Owner: Codex. Item: reuse completed transcripts in the web app.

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
