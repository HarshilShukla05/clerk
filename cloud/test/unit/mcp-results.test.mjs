import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildMcpServer } from "../../src/mcp";
import { getTranscript } from "../../src/service";
import { createBatch, readBatch, waitForBatch } from "../../src/batches";
import { accountSummary, getUser } from "../../src/db";
import { ClerkError } from "../../src/canonical";
import { PLANS } from "../../src/plans";

vi.mock("../../src/service", async original => ({ ...await original(), getTranscript: vi.fn() }));
vi.mock("../../src/db", async original => ({ ...await original(), getUser: vi.fn(), accountSummary: vi.fn() }));
vi.mock("../../src/batches", async original => ({ ...await original(), createBatch: vi.fn(), readBatch: vi.fn(), waitForBatch: vi.fn() }));

const env = { PUBLIC_URL: "https://clerk.example" };
const ctx = { waitUntil: vi.fn() };
const props = { userId: "user-1", email: "user@example.com" };
const transcript = {
  id: "fixture", url: "https://www.youtube.com/watch?v=fixture", title: "Fixture video",
  uploader: "Example creator", platform: "YouTube", source: "captions", transcriptLang: "en",
  text: "alpha ".repeat(200), duration: 60, fetchedAt: "2026-12-24T00:00:00Z",
  segments: [{ start: 0, end: 3, text: "An opening." }, { start: 30, end: 35, text: "A useful quotation." }],
};
const batch = {
  id: "00000000-0000-4000-8000-000000000001", user_id: props.userId, kind: "links",
  status: "done", note: null, error_code: null, error: null,
};
const item = (index, extra = {}) => ({
  batch_id: batch.id, idx: index, url: transcript.url + index, title: "Video " + index,
  status: "done", body: JSON.stringify({ ...transcript, text: "Words for " + index }),
  posted_at: null, duration: null, source: "captions", error_code: null, error: null,
  ...extra,
});
let client, server;
const text = result => result.content.filter(c => c.type === "text").map(c => c.text).join("\n");
const call = (name, args = {}) => client.callTool({ name, arguments: args });

beforeEach(async () => {
  vi.clearAllMocks();
  getTranscript.mockResolvedValue({ transcript, cacheHit: false });
  getUser.mockResolvedValue({ id: props.userId, email: props.email });
  accountSummary.mockResolvedValue({ plan: PLANS.free, used: 2, left: 23 });
  createBatch.mockResolvedValue(batch);
  readBatch.mockResolvedValue({ batch, items: [item(0)] });
  waitForBatch.mockResolvedValue({ batch, items: [item(0)] });
  server = buildMcpServer(env, ctx, props);
  client = new Client({ name: "contract-test", version: "1" });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await server.connect(s);
  await client.connect(c);
});
afterEach(async () => { await client.close(); await server.close(); vi.restoreAllMocks(); });

it("advertises object output contracts and the real side effects to an MCP client", async () => {
  const { tools } = await client.listTools();
  expect(tools).toHaveLength(6);
  for (const tool of tools) {
    expect(tool.outputSchema.type).toBe("object");
    expect(tool.outputSchema.properties.schema_version.const).toBe(1);
  }
  for (const name of ["get_transcript", "search_transcript", "transcribe_profile", "transcribe_videos"]) {
    expect(tools.find(t => t.name === name).annotations).toMatchObject({ readOnlyHint: false, idempotentHint: false, destructiveHint: false });
  }
  expect(tools.find(t => t.name === "get_batch_transcripts").annotations.readOnlyHint).toBe(true);
});

it("returns the exact bounded transcript page with provenance and a usable cursor", async () => {
  const result = await call("get_transcript", { url: transcript.url, offset: 100, max_chars: 500 });
  expect(result.isError).not.toBe(true);
  expect(result.structuredContent).toMatchObject({ schema_version: 1, ok: true,
    transcript: { url: transcript.url, source: "captions", language: "en", fetched_at: transcript.fetchedAt },
    page: { text: transcript.text.slice(100, 600), offset: 100, next_offset: 600, total_chars: 1200, timestamps: false },
  });
  expect(text(result)).toContain(result.structuredContent.page.text);
  expect(text(result)).toContain("offset=600");
  expect(getTranscript).toHaveBeenCalledExactlyOnceWith(env, ctx, props.userId, transcript.url, { lang: undefined });
  const end = await call("get_transcript", { url: transcript.url, offset: 1200, max_chars: 500 });
  expect(end.structuredContent.page).toMatchObject({ text: "", next_offset: null });
});

it("pages the timestamped representation consistently instead of returning hidden full text", async () => {
  const result = await call("get_transcript", { url: transcript.url, timestamps: true });
  expect(result.structuredContent.page.text).toBe("[0:00] An opening.\n[0:30] A useful quotation.");
  expect(result.structuredContent.page.timestamps).toBe(true);
  expect(result.structuredContent.page.next_offset).toBeNull();
  expect(text(result)).toContain(result.structuredContent.page.text);
});

it("returns search hits as evidence data and returns an empty array for no match", async () => {
  const found = await call("search_transcript", { url: transcript.url, query: "USEFUL" });
  expect(found.structuredContent).toMatchObject({ ok: true, url: transcript.url, query: "USEFUL",
    hits: [{ start: 30, time: "0:30", text: "A useful quotation." }], limit: 20 });
  const empty = await call("search_transcript", { url: transcript.url, query: "absent" });
  expect(empty.structuredContent.hits).toEqual([]);
  expect(empty.isError).not.toBe(true);
});

it.each([
  ["transcribe_profile", { url: "https://www.youtube.com/@fixture" }],
  ["transcribe_videos", { urls: [transcript.url] }],
])("%s returns an immediate handle without entering the wait loop", async (name, args) => {
  const running = { ...batch, status: "listing" };
  createBatch.mockResolvedValue(running);
  readBatch.mockResolvedValue({ batch: running, items: [] });
  const result = await call(name, { ...args, wait_seconds: 0 });
  expect(result.structuredContent).toMatchObject({ ok: true, batch_id: batch.id, status: "listing", items: [], poll_after_seconds: 60 });
  expect(readBatch).toHaveBeenCalledExactlyOnceWith(env, props.userId, batch.id);
  expect(waitForBatch).not.toHaveBeenCalled();
  expect(createBatch).toHaveBeenCalledTimes(1);
});

it.each([undefined, 7])("keeps the default wait and honors a bounded custom wait: %s", async wait_seconds => {
  const result = await call("transcribe_videos", { urls: [transcript.url], ...(wait_seconds === undefined ? {} : { wait_seconds }) });
  expect(result.structuredContent.batch_id).toBe(batch.id);
  expect(waitForBatch).toHaveBeenCalledExactlyOnceWith(env, props.userId, batch.id, wait_seconds === undefined ? 40000 : 7000);
});

it("returns partial outcomes and the same page in structured and readable results", async () => {
  const large = item(0, { body: JSON.stringify({ ...transcript, text: "word ".repeat(3000) }) });
  const items = [large, item(1), item(2, { status: "failed", body: null, error_code: "NO_SPEECH", error: "No words found." }),
    item(3, { status: "skipped", body: null, error_code: "QUOTA", error: "Monthly limit reached." })];
  readBatch.mockResolvedValue({ batch, items });
  const first = await call("get_batch_transcripts", { batch_id: batch.id, max_chars: 2000 });
  const data = first.structuredContent;
  expect(data.counts).toEqual({ total: 4, done: 2, working: 0, failed: 1, skipped: 1 });
  expect(data.items).toHaveLength(1);
  expect(data.items[0].truncated).toBe(true);
  expect(data.items[0].text.length).toBeLessThan(2000);
  expect(text(first)).toContain(data.items[0].text);
  expect(data.next_start).toBe(1);
  expect(text(first)).toContain("start=1");
  const next = await call("get_batch_transcripts", { batch_id: batch.id, start: data.next_start });
  expect(next.structuredContent.items.map(i => i.index)).toEqual([1, 2, 3]);
  expect(next.structuredContent.items[1]).toMatchObject({ status: "failed", text: null, error: { code: "NO_SPEECH" } });
  expect(next.structuredContent.items[2]).toMatchObject({ status: "skipped", text: null, error: { code: "QUOTA" } });
  expect(next.structuredContent.next_start).toBeNull();
  expect(next.structuredContent.poll_after_seconds).toBeNull();
  expect(getTranscript).not.toHaveBeenCalled();
  expect(createBatch).not.toHaveBeenCalled();
  expect(readBatch).toHaveBeenCalledWith(env, props.userId, batch.id);
});

it("distinguishes expired results, pending work, and a failed batch from a failed tool call", async () => {
  readBatch.mockResolvedValue({ batch: { ...batch, status: "running" }, items: [item(0, { body: null }), item(1, { status: "pending", body: null })] });
  let result = await call("get_batch_transcripts", { batch_id: batch.id });
  expect(result.structuredContent.items[0]).toMatchObject({ status: "done", text: null, error: { code: "RESULT_EXPIRED" } });
  expect(result.structuredContent.items[1]).toMatchObject({ status: "pending", text: null, error: null });
  expect(result.structuredContent.poll_after_seconds).toBe(60);
  readBatch.mockResolvedValue({ batch: { ...batch, status: "failed", error_code: "NO_NODES", error: "No node." }, items: [] });
  result = await call("get_batch_transcripts", { batch_id: batch.id });
  expect(result.isError).not.toBe(true);
  expect(result.structuredContent).toMatchObject({ ok: true, status: "failed", error: { code: "NO_NODES", message: "No node." } });
});

it("returns predictable account data and handles a missing account", async () => {
  expect((await call("account_status")).structuredContent).toMatchObject({ ok: true, plan: "free", used: 2, left: 23, limit: 25, max_duration_seconds: 600 });
  getUser.mockResolvedValue(null);
  const result = await call("account_status");
  expect(result.isError).toBe(true);
  expect(result.structuredContent.error.code).toBe("NOT_SIGNED_IN");
});

it("preserves known error codes without exposing unexpected error details", async () => {
  getTranscript.mockRejectedValue(new ClerkError("QUOTA", "Monthly limit reached."));
  let result = await call("get_transcript", { url: transcript.url });
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toMatchObject({ schema_version: 1, ok: false, error: { code: "QUOTA" } });
  expect(text(result)).toBe(result.structuredContent.error.message);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  getTranscript.mockRejectedValue(new Error("private database detail"));
  result = await call("get_transcript", { url: transcript.url });
  expect(result.structuredContent.error.code).toBe("INTERNAL");
  expect(JSON.stringify(result)).not.toContain("private database detail");
  expect(log).toHaveBeenCalled();
});

it("rejects invalid wait values before creating a job", async () => {
  for (const wait_seconds of [-1, 41, 0.5]) {
    // The SDK owns validation failures and returns isError without entering the handler.
    const result = await call("transcribe_videos", { urls: [transcript.url], wait_seconds });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("Input validation error");
  }
  expect(createBatch).not.toHaveBeenCalled();
});
