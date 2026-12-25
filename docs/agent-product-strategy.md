# Clerk for agents and workflows

Owner: Codex. Review date: 2026-12-24. Product hypotheses and prototype scope.

**Research-first update:** New feature work is paused. Read
[market-validation.md](market-validation.md) for the source ledger, revised card
priorities, search-data gaps and required validation gate. The cards below describe
possible scopes, not a validated build queue. A1 remains an unfinished draft.

## Product thesis

Make video evidence usable in any agent or workflow. A developer sends a public
video link or a bounded set of creator links. Clerk returns source text, timestamps,
provenance and explicit processing states. The developer chooses the model and the
next action. The web app is a way to try and inspect the same service.

The first customer to validate is a small team that builds research or content
workflows. One integration can lead to recurring use across many end users. Keep
individual researchers and creators as a discovery path. Neither demand nor a
revenue forecast has been measured in this session.

## What the repository proves

Reviewed main `eb0144a` and the open PRs. PR #29 contains the separate browser
workspace release. This work starts from main and does not depend on that PR.

| Existing capability | Current gap for an agent builder |
| --- | --- |
| OAuth MCP with six tools | Results are text. The end-to-end test extracts a batch ID with a regular expression. There are no advertised output schemas. |
| API keys and REST transcript/batch endpoints | Authentication is separate from MCP. There is no published OpenAPI contract or tested workflow starter. |
| Durable background batches and owner-only reads | MCP batch starts wait up to 40 seconds. Clients cannot request an immediate job handle. |
| Cache and transcript paging | Successful shared-cache reads count again. Repeated search or character paging can use more allowance. |
| Seven-day batch results | Polling existing batches avoids a new transcription, but this workflow is poorly exposed. |
| Public-video access and some platform restrictions | A platform's own access limits remain a dependency. More integrations do not remove that risk. |
| Optional private-machine processing | Potential differentiation, but separate authorization and operational work remain. |

Current sources: `cloud/src/mcp.ts`, `api.ts`, `service.ts`, `batches.ts`, `plans.ts`,
`cloud/test/e2e.mjs` and `docs/profile-transcripts.md`. Existing open work on monitoring
and source discovery stays with its current owners.

## Primary-source research

- [MCP tool schemas](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/schema/2025-11-25/schema.ts): tools can advertise an output schema. Tool annotations describe side effects and idempotency; they are hints, not security controls.
- [OpenAI Agents MCP guide](https://github.com/openai/openai-agents-python/blob/main/docs/mcp.md): supports hosted, Streamable HTTP and local transports. Authentication, tool selection, schema compatibility and errors are integration concerns.
- Clerk already uses server SDK 2.4.0 and a Streamable HTTP client in its tests.
  Verify against that installed combination as well as the published protocol.

These sources establish compatibility requirements, not market size or willingness
to pay. A later market pass retrieved competitor pages and pricing successfully;
see the linked evidence ledger. Worldwide search demand and customer willingness
to pay remain unmeasured. The connected Search Console subscription is inactive.

## Ranked feature cards

### A1. Machine-readable MCP results — prototype paused

**User:** an engineer connecting Clerk to an agent or an orchestration step.
**Job:** branch on a result or error without parsing prose.
**Ship:** output schemas; structured transcript pages, search hits, batch state,
per-item outcomes and account limits; readable text retained for chat clients.
Add `wait_seconds: 0` to batch starts to return a handle without waiting for work.

**Acceptance:** a real MCP client lists the schemas and reads results without regex;
bounded pages match text output; failures retain codes; failed items are distinct
from a failed tool call; the zero-wait path does not wait for transcription.
**Value hypothesis:** fewer integration failures and faster first successful call.
**Cost:** low relative to a new service; reuses current storage and jobs.

### A2. Safe automation runs — investigate first

**User:** an agent loop, n8n flow or backend job that can retry after a timeout.
**Job:** submit once, resume by ID and read the same result without another charge.
**Ship:** account-scoped idempotency keys, request receipts, explicit retention and
bounded read/search operations over an owned result. Reusing a key with a different
payload returns a conflict. Preserve the original outcome across retries.

**Acceptance:** disconnect after acceptance, retry, and prove one job and one charge;
test concurrent duplicates, account isolation, expired receipts and conflicts.
**Value hypothesis:** confidence to run Clerk unattended and use it more often.
**Dependency:** a transactional accounting/receipt design and cost measurements.
Do not label the current POST endpoints idempotent. Until this exists, keep the
batch ID and poll it; do not automatically repeat a timed-out create call.

### A3. Integration kit — shortest route to activation

**User:** a developer or automation builder trying Clerk for the first time.
**Ship:** a verified OpenAPI document, Python and TypeScript examples, an importable
n8n HTTP workflow, and a deterministic sample mode that costs no transcript credit.
Keep MCP OAuth and REST API-key setup distinct. Start with thin examples; publish
SDK packages only when repeated integration needs justify versioned packages.

**Acceptance:** a new developer completes one real workflow from the guide; example
tests cover success, quota failure, a partial batch and a lost response. No hardcoded
secrets. Validate n8n import in n8n before claiming compatibility.
**Target to validate:** first successful workflow within ten minutes, measured from
starting setup. This is a target, not a current result.

### A4. Evidence retrieval for research agents

**User:** a research or question-answering agent with a limited context window.
**Ship:** search owned result sets and return bounded passages with source URL,
creator, language, timestamp and transcript source. Distinguish captions from
speech-to-text. Use deterministic retrieval first; evaluate semantic retrieval only
when literal search misses important questions in a labeled test set.

**Acceptance:** every returned quotation resolves to the stored source passage;
missing captions, unavailable timing and unsupported claims remain explicit.
**Value hypothesis:** higher citation accuracy and fewer tokens sent to the model.
Measure task accuracy, source traceability and payload size, not an invented model
confidence score. Depends on A2 for predictable repeated reading.

### A5. Creator watchlists and change feeds

**User:** an agency or market-research workflow checking the same creators weekly.
**Ship:** an explicit list of supported creators, a schedule, a cursor for new
videos, a maximum cost per run and a pull feed. Add verified webhook destinations
and signed delivery only after the pull feed is dependable.

**Acceptance:** a run with no new videos uses no transcription credits; overlap
between runs does not duplicate work; delayed and deleted videos have clear states;
pause, delivery retries and recovery work. Start with YouTube. Do not imply that
Instagram profile listing or hosted TikTok access already works.
**Value hypothesis:** natural recurring use. Validate with teams already doing
manual weekly collection before building a general scheduler.

### A6. Bring video evidence into a knowledge base

**User:** a team with an existing search, RAG or internal assistant system.
**Ship:** chunk export with source identifiers, timestamps, language and update
metadata. Keep embeddings optional and let the caller choose their vector store.
Begin with one integration requested by an actual design partner.

**Acceptance:** reimport updates the same records, deleted sources can be removed,
and access boundaries follow the source. Avoid silently retaining private content
in the shared transcript cache. Validate rights and private-upload requirements
before extending the current public-link product.
**Value hypothesis:** Clerk becomes a durable input to an existing team workflow.

### A7. Team controls and developer economics

**User:** a small company embedding Clerk in a customer-facing agent.
**Ship after usage exists:** project-level keys, per-project budgets, usage receipts,
cost and failure breakdowns, rotation and clear retention controls.

**Acceptance:** a noisy project cannot exceed its configured budget; disabling a
key stops new work; usage reconciles to receipts. Meter successful ingestion and
result reads transparently. Test any pricing change against actual per-minute cost
and support burden before publishing it. The current plan constants are not evidence
that payments or a sustainable margin are validated.

## Creative workflows to test with users

| Workflow | Clerk's role | What stays with the user's agent |
| --- | --- | --- |
| Multi-source research brief | Collect selected videos and return passages with timestamps | Compare claims, identify disagreement and write the brief |
| Competitor messaging monitor | Return new creator videos and source excerpts | Explain changes and draft a digest for review |
| Tutorial support assistant | Supply exact steps from a chosen tutorial | Answer a user's question with a source link |
| Creator content reuse | Extract text from a creator's authorized videos | Draft posts, newsletters or show notes for approval |
| Learning assistant | Supply lecture passages and provenance | Generate study questions and check answers against the source |
| Podcast research archive | Ingest permitted episodes within supported limits | Search themes and compare statements over time |
| Claims review workflow | Return the source passage behind a quote | Assess it against independent evidence; Clerk does not certify truth |

Test two workflow concepts: a multi-video research brief and a transcript-to-document
workflow. Observe current tasks and test prototypes before implementing templates.

## Focus and sequencing

1. Complete the market-validation gate for a single workflow. Obtain search data
   where possible and direct evidence of current tasks, alternatives and repeat use.
2. Investigate A2's reliability/accounting problem and A3's setup friction with
   target builders. Keep A1 in draft while its market relevance and HTTP defect
   remain unresolved. PR #29 remains separate and is not deployed by this work.
3. Compare A4 and A5 using recurring task evidence. Do not expand the roadmap until
   the selected experiment passes its stated threshold.
4. Implement and release only the validated scope. Measure repeat use, processing
   cost and support burden before choosing the next card.

Avoid a general chat UI, another generic summarizer, a large connector catalog or
unlimited ingestion promises at this stage. They add model cost, maintenance or
distribution work before the core integration is dependable.

## Measurement and stop rules

Proposed primary measure: weekly active integrations that obtain a useful result
and return in a later week. Track time to first successful call, successful jobs
per active integration, seven-day integration retention, duplicate-charge incidents,
terminal error rates by platform, queue delay and cost per completed audio minute.
Capture event types and opaque job references; do not collect transcript text,
source URLs or queries for product analytics.

Use a baseline before setting uplift targets. If developers cannot connect, invest
in A3. If they connect but do not return, test the workflow's usefulness. If repeated
use is blocked by errors, fix reliability before acquisition. If costs exceed the
price, change limits or the commercial offer before scaling. Do not infer willingness
to pay from stars, raw tool calls or a successful demo.

## Current release boundary

This draft preserves an unfinished A1 prototype and documents the rest. It does not promise idempotent POSTs,
free repeated single-transcript calls, webhooks, schedules, API-key authentication
on MCP, a published SDK, or a live deployment. Cloudflare deployment access remains
unconfigured in the current environment.
