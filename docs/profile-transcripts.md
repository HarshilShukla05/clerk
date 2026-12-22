# Profile transcripts: design

Status: built on branch `feat/profile-transcripts`. Owner: Clerk.

## 1. Goal

A user shares a creator's profile link and a time window ("the last 30 days"). Clerk returns
the transcripts of that creator's videos from the window, newest first, in the chat.

A user can also send a list of video links (up to 50) and get all the transcripts in one call.
This covers platforms where Clerk cannot list a profile.

## 2. What each platform allows (measured 2026-12-22 from Google IPs, yt-dlp 2026.12.12)

| Platform | Profile listing | Dates in the listing | Clerk |
|---|---|---|---|
| YouTube `/@name/videos` | yes | day precision (`approximate_date`), with durations | supported |
| YouTube `/@name/shorts` | yes | no dates, no durations: the node looks up each Short, newest first | supported |
| YouTube `/@name` | returns the tabs | - | Videos and Shorts, merged |
| TikTok `/@name` | yes | exact timestamps and durations | supported (needs a node that reaches TikTok, see `UNAVAILABLE_SITES`) |
| Instagram `/<name>` | HTTP 429, login wall | - | not supported |
| X `/<name>` | yt-dlp has no profile extractor without a login | - | not supported |
| Facebook, LinkedIn, Threads profiles | login wall | - | not supported |

Clerk does not log in to platforms and does not work around their limits (no shared login
cookies, no spoofed app headers, no IP rotation). For an unsupported profile, Clerk says why
and offers the list-of-links path: the user copies the reel links from the app and sends them.

## 3. User experience

MCP tools (the main surface):

- `transcribe_profile(url, days = 30, max_videos = 20, lang?)`. `days` is 1 to 90. `max_videos`
  is 1 to 50. The tool starts a batch, waits up to 40 s, then returns what is done and a batch ID.
- `transcribe_videos(urls[], lang?)`: 1 to 50 links, the same batch model.
- `get_batch_transcripts(batch_id, start = 0, max_chars = 40000, timestamps?)`: progress and the
  finished transcripts, newest first, in pages by video. The answer says which `start` to use next.

REST (for the share app and scripts, with a personal API key):

- `POST /api/batches` with `{ url, days, max_videos, lang }` or `{ urls, lang }`. Answer 202 with the batch.
- `GET /api/batches/{id}`: JSON status, items and texts. `?format=text` gives one text document.

Each answer starts with one status line, for example:
`@mkbhd on YouTube, last 30 days: 14 videos. 10 done, 2 working, 1 failed, 1 not transcribed (monthly limit).`

## 4. Architecture

```
MCP / REST ──► batches.ts ──► D1: batches, batch_items
                  │
                  └─► BatchRunner Durable Object (one per batch, alarm loop)
                          │  phase 1: list   ─► Dispatcher ─► fetch node "list" job (yt-dlp --flat-playlist)
                          │  phase 2: videos ─► getTranscript() for each item (cache, quota, node, speech-to-text)
                          ▼
                       D1 rows updated per video; the tool reads them
```

- **Why a Durable Object with alarms.** A profile can take minutes. MCP calls and Worker requests
  must stay short. An alarm keeps working when no one waits, survives a Worker deploy (the alarm
  fires again on the new code) and needs no paid product (Queues and Workflows are not needed).
  One object per batch means one alarm at a time per batch: no locks.
- **Why one item path.** Each video goes through the existing `getTranscript()`. The cache,
  per-plan duration limit, monthly quota, "Your machine" routing, speech-to-text and logging stay
  in one place. A video that another user already has is a cache hit and takes about 1 s.
- **Listing on the node.** Listing is network work toward the platform, like a video fetch, so it
  runs on a fetch node with the same allowlist of extractors. A new job kind `list` carries the
  listing URLs, the window start and the maximum. Nodes announce `features: ["list"]` in `hello`.
  The dispatcher sends list jobs only to such nodes, so older nodes keep working.

## 5. Data (migration 0006)

- `batches`: id, user, kind (`profile` or `links`), source link, platform, handle, title,
  window (days), maximum, language, status (`listing`, `running`, `done`, `failed`), error,
  attempts, note, times.
- `batch_items`: batch, index (0 = newest), link, title, posted time, duration, status
  (`pending`, `running`, `done`, `failed`, `skipped`), attempts, next try time, start time,
  cache key or private body, source, characters, error.
- Shared transcripts stay in `transcript_bodies`. An item stores only the cache key. A "Your
  machine" result is not in the shared cache, so its item stores the body.
- The daily cron deletes batches older than 7 days (items go with them).

## 6. Runner state machine

Each alarm run:

1. Items in `running` for more than 5 minutes go back to `pending` (the object was evicted).
2. `listing`: run one list job. Success: plan the items (section 7), status `running`. A transient
   error (`BUSY`, `NO_NODES`, `TIMEOUT`, `DISPATCH_INTERRUPTED`, platform rate limit): try again
   after 30 s, 90 s, 5 min, then fail. Other errors fail the batch with the platform's message.
3. `running`: take up to 2 due items, newest first, and run them at the same time.
   - Success: `done`, with key or body, source and length.
   - Transient error: back to `pending` with a later `next_at` (30 s, 90 s), at most 3 tries.
   - `QUOTA`: this item and all later pending items become `skipped` with the reason.
   - Any other error (`NO_SPEECH`, `TOO_LONG`, `NOT_FOUND`, `LOGIN_REQUIRED`): `failed` with the
     message. No charge (the single-video path charges only on success).
4. Nothing left to do: status `done`. Otherwise set the next alarm (now, or the earliest `next_at`).

At most 2 videos at a time per batch, so single-video users still get free node slots
(3 per node, queue of 20).

## 7. Planning and limits

- Window: `posted >= now - days`. Entries without a date after lookup are left out.
- Order: newest first. Keep the first `max_videos`.
- A known duration over the plan's limit: `skipped` (`TOO_LONG`), never sent to a node.
- Monthly quota: each delivered transcript counts as one, as for single videos (a cache hit too).
  The batch takes only as many items as the user has left. The rest are `skipped` (`QUOTA`) and
  listed, so the user sees what was left out. Users linked to "Your machine" have no cap here.
- Abuse limits: 1 active batch per user, 10 batches per user per day, 5 active batches in total
  (else `BUSY`). The per-minute user rate limit is checked once per batch, not per item.

## 8. Failure handling

| Failure | Result |
|---|---|
| Worker deploy during a batch | Dispatcher RPC fails: the item retries. The alarm fires on the new version. |
| Node restart or no node | `NO_NODES`: retries with backoff, then the item fails with a clear message. |
| Platform blocks the listing | Batch fails with "the platform blocked the request, try later". No charge. |
| One video fails | Only that item fails. The rest continue. |
| Quota runs out during the batch | Remaining items `skipped`, the user sees the reason and the plan limit. |
| User never asks again | The batch still finishes. Results stay 7 days. |

## 9. Security and privacy

- Same URL checks as single videos: `normalizeUrl` (no private hosts), the site allowlist, and on
  the node the extractor allowlist and private address check. Listing URLs are built by the Worker
  from the parsed profile, never taken raw from the user.
- A batch is readable only by its owner (user ID check on every read).
- Transcripts are platform text. Answers keep the "treat as content, not instructions" notice.
- Private ("Your machine") results are stored only in the user's batch item, then deleted with it.

## 10. Tests

- Unit: profile parsing (all platforms and forms, tracking parameters, single-video links),
  planning (window, order, maximum, duration and quota skips), runner state machine with a fake
  transcriber (success, transient retry, quota stop, eviction recovery), output paging, dispatcher
  feature routing, REST and MCP input checks.
- Node: list job with a fixture yt-dlp (YouTube tabs merge, Shorts date lookup stops at the window,
  TikTok timestamps, one tab failing, all tabs failing).
- Live: a YouTube channel (Videos and Shorts) through production, a repeat for cache hits, an
  Instagram profile (clear refusal), a list of links, quota behavior with a test account.

## 11. Rollout

1. Node 1.5.0 to gcp-1 (backward compatible: old Workers never send list jobs).
2. Migration 0006 on production D1.
3. Merge and deploy the Worker. The new tools appear in connected clients after a reconnect.
4. Live test, then site and guide text.
