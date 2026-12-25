# Clerk market validation

Research date: 2026-12-24. Owner: Codex.
Status: initial desk research complete; worldwide demand and customer validation incomplete.

## Decision

Pause new feature implementation and deployment until a feature has an evidence
card and passes the validation gate below. Preserve the existing MCP prototype in
draft PR #30. Technical compatibility alone does not validate a product bet.

The most promising audience to investigate first is a developer or automation
builder with a recurring video-to-text workflow. Investigate dependable batch
processing, predictable charges and easy setup first. Treat channel-wide evidence
search as the next experiment. These are research priorities, not approved build
commitments or measured revenue opportunities.

Generic transcript extraction, MCP connectivity, exports and AI summaries already
have direct competitors. A broad feature checklist is unlikely to distinguish
Clerk. Clerk needs a specific workflow where customers can demonstrate a better
result, lower operating effort or a worthwhile cost advantage.

## Evidence ledger

All sources below were read on the research date. Vendor pages establish advertised
capabilities and offers; they do not establish actual reliability, revenue or
customer satisfaction. Forum posts and issue reports are anecdotes, not a
representative customer survey. Dates matter: older posts establish historical
problems, not proof that those products still have those bugs.

| ID | Source and source date | Observation | Implication and limit |
| --- | --- | --- | --- |
| E1 | [Supadata product](https://supadata.ai/), current page | Advertises video transcripts, timestamps, metadata, AI fallback, MCP and structured video analysis. | API/MCP access and timestamps are already offered. No independent performance test performed. |
| E2 | [Supadata integrations](https://docs.supadata.ai/integrations/overview), current documentation | Lists Python, Node.js, n8n, Zapier, Make, ActivePieces and AI agents. | An integration kit is a normal expectation. The page does not prove adoption of each integration. |
| E3 | [Supadata pricing](https://supadata.ai/pricing), current offer | Free tier: 100 credits/month. Basic: $5/month billed annually, 300 credits/month. A transcript is 1 credit; generated transcription is 2 credits/minute. | There are low-priced alternatives. Caption extraction and audio transcription have different economics. Listed prices are offers, not evidence of purchases. |
| E4 | [YouTubeTranscript.dev product](https://youtubetranscript.dev/) and [MCP guide](https://youtubetranscript.dev/mcp-docs), current pages | Advertises MCP, API, channels/playlists, timestamped research, exports, summaries and audio fallback. | Much of the initial Clerk roadmap already has a direct alternative. Vendor user-count and quality claims were not verified or used to estimate demand. |
| E5 | [YouTubeTranscript.dev pricing](https://youtubetranscript.dev/pricing), current offer | Displayed Basic subscription: $9/month for 1,200 credits. Rate card: captions 1 credit/video; audio 1 credit per 2 minutes, rounded up; failed runs 0 credits. | Predictable success-based charging is a competitive expectation. Do not equate credits across vendors or infer willingness to pay from a price page. |
| E6 | [AssemblyAI documentation](https://www.assemblyai.com/docs), current documentation | Offers recorded-audio APIs, SDKs, MCP and speech-understanding features. | For customers with their own media files, general speech APIs are substitutes. This does not show equivalent public-video URL access. |
| E7 | [youtube-transcript-api #303](https://github.com/jdepoix/youtube-transcript-api/issues/303), opened 2024-07-17, closed 2025-03-11 | Reporter obtained a transcript locally but received a misleading disabled-transcript error on a cloud machine. | Historical evidence of deployment and diagnosis pain. It is a closed issue, not a current outage claim. |
| E8 | [youtube-transcript-api #553](https://github.com/jdepoix/youtube-transcript-api/issues/553), opened 2026-01-04 | Reporter says one unavailable transcript stopped a multi-video run. | Per-item outcomes and partial completion solve a concrete workflow problem. Preserve failure causes; silently returning empty text would hide the problem. |
| E9 | [n8n #26571](https://github.com/n8n-io/n8n/issues/26571), opened 2026-03-05 | Reporter describes 19 video inputs producing 361 outputs and unnecessary Apify credit use. | Duplication and cost visibility matter in real automation. One unverified report; it does not establish the root cause or imply Clerk idempotency would alone fix it. |
| E10 | [Best YouTube transcript app in n8n?](https://community.n8n.io/t/best-youtube-transcript-app-in-n8n/104021), 2025-04-21 | User asks for a working option because examples they found were deprecated or outdated. Replies name alternatives. | A maintained, tested setup path has value. Current alternatives must be compared before claiming an unmet need. |
| E11 | [Get YouTube Transcript](https://community.n8n.io/t/get-youtube-transcript/34730), 2023-12-31 | User cannot translate a working Python transcript script into an n8n HTTP/credential setup. | Concrete historical setup friction. Distinguish Clerk API-key setup from MCP OAuth. |
| E12 | [My Personal YouTube AI Assistant](https://community.n8n.io/t/my-personal-youtube-ai-assistant/63234), 2024-11-27 | Creator describes moving their videos into Airtable/Notion/Drive and transcript data into a vector database. | A concrete content-vault workflow exists. It is a tutorial showcase, not verified production adoption or payment evidence. |
| E13 | [RAG search for a YouTube channel](https://community.n8n.io/t/i-built-rag-search-for-a-youtube-channel/91567), 2025-03-23 | Author built search for repeated questions across office-hour recordings; a reader asks whether the APIs cost money. | A specific source-search job and price sensitivity. The post includes a promotion, so treat it as a builder example, not independent endorsement. Historical prices in replies were not reused. |
| E14 | [Hacker News request](https://news.ycombinator.com/item?id=40909427), in a 2024-07-08 discussion | Commenter wants to search and download transcripts across a channel. | Direct qualitative support for channel search. It is one old request, with no evidence of a paid commitment. |
| E15 | [Hacker News transcript discussion](https://news.ycombinator.com/item?id=34039362), 2022-12-18 | Readers discuss skimming, searching and timestamp navigation; others point to existing native transcript features. | Browser reading has utility but free substitutes exist. Historical discussion engagement is not current market size. |

### Collection and exclusions

Reviewed direct vendor pages and pricing, GitHub issues, n8n community threads and
Hacker News discussions. Read the underlying posts, not just search snippets.
Several recent n8n search results were vendor announcements. Count those as supply
and competition, not independent customer demand. Unrelated GitHub search hits were
excluded. No source media or third-party video transcripts were retrieved.

Google Trends returned HTTP 429 for a worldwide five-year comparison. Google search
returned a JavaScript interstitial; DuckDuckGo returned a human challenge. A Bing
response contained broad, unrelated YouTube results, so it was excluded. The n8n
template-list page did not apply the search filter in its returned HTML, so its
total template count was not treated as transcript demand. No Reddit demand claims
are made. The previously connected Search Console tool had an inactive subscription;
even working Search Console data would cover an owned site, not the global market.

The public pages that had returned 403 in the earlier technical pass were accessible
in this pass. This report supersedes that earlier limitation for the pages above.
Local source snapshots are in `/workspace/scratch/clerk-market-research/`; only
paraphrased findings and source links belong in the repository.

## Worldwide search research still required

Do not call this an international market validation. The qualitative sample is
mostly English-speaking developer communities. No verified search volumes, growth
rates, country rankings, conversion rates or market-size estimates are available.

Use the query worksheet in [market-query-plan.csv](market-query-plan.csv). A connector
with Google Trends and keyword-volume tools was identified and suggested, but was
not connected at the time of this report. Access to a provider and its data is still
required. Do not infer volume from search result counts.

Collection protocol:

1. Compare worldwide interest over five years, twelve months and ninety days. Use
   complete weeks/months and record exact dates, category, search type and geography.
   Google Trends values are normalized relative interest, not counts of searches.
2. Split broad consumer queries from API, MCP and automation intent. Include
   competitor/alternative queries and the actual user problem, not only a technology
   name such as MCP. MCP interest alone does not imply demand for Clerk.
3. Compare terms in the same request. If multiple batches are required, include a
   shared anchor term, check for low-volume suppression and avoid direct comparisons
   between independently normalized charts. Repeat noisy estimates before concluding
   a trend. A zero or unavailable series does not establish zero demand.
4. Inspect regions using both relative interest and separate absolute-volume estimates.
   Start with US, India, UK, Brazil, Germany and Japan as a diverse test set, not a
   claimed ranking. Expand based on observed data. Validate local phrases and include
   topic-based comparisons where appropriate; English terms alone miss local intent.
5. Record monthly search estimates, provider, country/language, date range, match
   rules, CPC currency and uncertainty. CPC is an advertising-auction signal, not
   customer willingness to pay. Do not add overlapping variants as unique demand.
6. Inspect the actual result pages for the strongest clusters: free tools, native
   platform features, commercial APIs, tutorials and existing automation templates.
   A high-volume query can have weak commercial intent or severe competition.
7. Save exports and a dated interpretation. Disclose missing locations or languages.
   Re-rank only after combining demand with alternatives, pilot outcomes and cost.

## Revised feature cards

Confidence describes evidence for the problem, not confidence in revenue. No card
currently qualifies for a new full implementation based on this research alone.

| Card | User job and evidence | Confidence and alternative | Smallest validation | Current decision |
| --- | --- | --- | --- | --- |
| A1: Structured MCP responses | Developer needs machine-readable states; protocol research and Clerk's own tests show the integration gap. E1/E4 show competing MCP offers. | High technical fit; low direct market evidence. An ordinary REST call is an alternative. | Run the same end-to-end task with builders using MCP and REST; observe whether parsing/async handling actually blocks completion. | Existing prototype stays draft. Fix its known HTTP error-schema failure only when implementation resumes. |
| A2: Predictable batch runs and charges | Automation builder needs partial completion, no accidental duplicate ingestion and understandable usage. E7–E10. | Medium problem evidence; no measured willingness to switch or pay. Existing batch services compete. | Observe a real repeated run, record duplicate work/support time, then test a receipt/result mock against the current path. Measure processing cost as well as saved effort. | First problem to investigate; receipt design is not yet approved for build. |
| A3: One maintained workflow starter | n8n builder needs a working video-to-document flow. E2/E10/E11. | Medium setup evidence; crowded template market. Existing provider nodes may already suffice. | Give three target builders a setup walkthrough/prototype and observe completion and errors without coaching. Compare with one existing alternative. | Validate one workflow before writing SDKs or a connector catalog. |
| A4: Search a channel with source passages | Researcher/support team needs to locate a statement across recordings. E13/E14; E4 shows competition. | Medium qualitative evidence; old anecdotes and showcase bias. Existing RAG workflows and research products compete. | Test ten representative questions on permitted text supplied by a pilot, comparing current search with a clickable passage mock. Measure correct source finding and time. | Second workflow experiment; no vector-service build yet. |
| A5: Creator watchlists | Analyst wants only new relevant videos in a recurring digest. E12 supports collection, but scheduled delta monitoring is inferred. | Low evidence for this exact job. RSS plus existing automation may suffice. | Have two teams describe and demonstrate their current weekly collection; simulate one digest from their chosen source list. | Hold until recurring manual work is observed. |
| A6: Knowledge-base export | Team wants existing video material searchable in its own stack. E12/E13. | Medium workflow existence, low unmet-need evidence. DIY transcript-to-vector flows already exist. | Test one schema/sample export with an actual target system and measure import effort. | Combine with A4 if one buyer needs both; avoid broad integrations. |
| A7: Team budgets and project keys | Embedded-product team needs control over recurring costs. E9 supports cost pain; project isolation need is inferred. | Low direct buyer evidence. Standard API vendors offer competing controls. | Review a target team's current usage/accounting process and the minimum control needed to adopt. | Hold until an embedding customer has the need. |

Potential initial offer: a dependable, bounded batch of selected videos delivered
as source text with per-video status and transparent usage, usable in one existing
workflow. This is a hypothesis to compare against Supadata, existing n8n nodes and
direct use of transcript libraries. Platform restrictions still apply; Clerk does
not promise to bypass access controls or rate limits.

## Validation gate before feature implementation

Every card must record:

- The specific user, their current workflow, problem frequency and consequence.
- Dated source links from at least two independent evidence types. A vendor page
  and its own blog count as one source family. Separate problem reports, vendor
  claims, search intent and observed use. Do not treat five SEO articles as five
  independent customer signals.
- The closest alternative and a concrete reason the user would switch. Include
  evidence against the idea and a condition that would disprove it.
- Search-demand findings or an explicit data gap. A focused B2B workflow may have
  low search volume; strong direct customer evidence can outweigh that weakness.
- The smallest experiment, the success threshold chosen before it starts, cost,
  duration, what can be learned and the next decision: build, revise or stop.
- Expected acquisition path, processing/support costs and the benefit being sold.
  Until those are measured, label ROI unknown rather than assign a numerical score.

For the first pilot, proposed learning thresholds are three relevant builders who
can show a current workflow, two who complete the proposed task and return for a
second run, and one explicit paid-pilot commitment at a price supported by measured
costs. These are small-sample decision rules, not statistical proof or current
results. If none return, revisit the job before adding features. A signup or a
positive interview answer alone does not pass the gate.

After a card passes, implement only its bounded scope, test the workflow, release
to the intended users, and measure successful repeat use and contribution margin.
Do not continue building the whole roadmap because one card passed. If a pilot
reveals incorrect accounting or a broken existing contract, handle that concrete
defect separately from a speculative feature expansion.

## Ready-to-use discovery questions

1. Show the last video-based task you completed. What started it and where did the
   result go? How often did you repeat it in the last month?
2. Which tools did you use, what failed, and how much time or money did that cost?
3. What did you already try? Why was the alternative insufficient?
4. What source detail must survive: timestamps, language, exact wording or metadata?
5. What happens on an unavailable video, partial batch or repeated request today?
6. What would make you switch, and who controls that budget? Would you run the next
   real task through a pilot with a specific price and limit?

These are prepared questions. No interviews, outreach, ads, purchases or customer
commitments occurred in this session.

## Engineering checkpoint

The A1 prototype predates the research-first correction. Preserve it for review;
do not use the effort already spent as evidence that it should ship.

- Worker type check: passed.
- Worker unit tests: 126 passed.
- Worker production dry-run bundle: passed; this is not a deployment.
- Real HTTP/OAuth MCP test: failed. The client rejects an error result against the
  successful transcript output schema (`transcript`/`page` missing, `ok` differs).
  Resolve error signaling across the transport and retain a regression test before
  calling A1 ready. Unit success does not override this failure.
- No production deployment. Cloudflare authentication remains unavailable, and the
  product-validation gate is now also pending.
