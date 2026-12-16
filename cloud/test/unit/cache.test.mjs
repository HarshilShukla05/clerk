import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { canonicalId, sha256Hex } from "../../src/canonical";
import { getTranscript, readCached } from "../../src/service";

const sql = file => readFileSync(new URL("../../" + file, import.meta.url), "utf8");
const url = "https://www.instagram.com/reel/ABC/";
let db, env, ctx, tasks, dispatch, key;
beforeEach(async () => {
  db = new DatabaseSync(":memory:");
  for (const file of readdirSync(new URL("../../migrations", import.meta.url)).sort()) {
    db.exec(sql("migrations/" + file));
  }
  db.exec("INSERT INTO users(id, google_sub, email, created_at) VALUES('me','test','me@example.com',1)");
  key = await sha256Hex(canonicalId(new URL(url)) + "||auto");
  dispatch = vi.fn();
  tasks = [];
  ctx = { waitUntil: p => tasks.push(p) };
  env = {
    DISPATCHER: { idFromName: name => name, get: () => ({ dispatch }) },
    DB: {
      prepare(query) {
        const stmt = db.prepare(query);
        return { bind(...args) {
          const params = Object.fromEntries(args.map((value, i) => [i + 1, value]));
          return { first: async () => stmt.get(params), run: async () => stmt.run(params) };
        } };
      },
      batch: statements => Promise.all(statements.map(s => s.run())),
    },
  };
});
afterEach(() => db.close());

function seed(id, body) {
  db.prepare("INSERT INTO transcript_bodies VALUES (?,?)").run(id, body);
  db.prepare("INSERT INTO transcripts(key,url,created_at) VALUES(?,?,1)").run(id, url);
}
const outcome = text => ({
  ok: true, nodeId: "test",
  result: { meta: { url, platform: "Instagram", duration: 30 }, stt: { segments: [{ text, start: 0, end: 1 }] } },
});

it("bypasses an old empty hit, does not charge silence and replaces it on a successful retry", async () => {
  seed(key, JSON.stringify({ text: " \t\n" }));
  expect(await readCached(env, key)).toBeNull();
  dispatch.mockResolvedValueOnce(outcome(" ")).mockResolvedValueOnce(outcome("नमस्ते"));
  await expect(getTranscript(env, ctx, "me", url)).rejects.toMatchObject({ code: "NO_SPEECH" });
  await Promise.all(tasks);
  expect(db.prepare("SELECT * FROM usage").all()).toHaveLength(0);
  expect(db.prepare("SELECT ok,error_code FROM requests").all()).toEqual([{ ok: 0, error_code: "NO_SPEECH" }]);
  expect((await getTranscript(env, ctx, "me", url)).cacheHit).toBe(false);
  await Promise.all(tasks);
  expect(db.prepare("SELECT transcripts FROM usage").get().transcripts).toBe(1);
  expect((await getTranscript(env, ctx, "me", url)).cacheHit).toBe(true);
  await Promise.all(tasks);
  expect(dispatch).toHaveBeenCalledTimes(2);
  expect((await readCached(env, key)).text).toBe("नमस्ते");
});

it("reviews and removes only verified blank bodies, preserving evidence and good data on rerun", () => {
  seed("blank", JSON.stringify({ text: "\n\t " }));
  seed("empty", JSON.stringify({ text: "" }));
  seed("good", JSON.stringify({ text: "a word" }));
  seed("unknown", "{}");
  seed("malformed", "bad json");
  db.exec("INSERT INTO requests(id,user_id,key,ok,created_at,cache_hit) VALUES('r','me','empty',1,5,1)");
  const review = sql("ops/review-empty-transcripts.sql");
  expect(db.prepare(review).all().find(row => row.user_id === "me")).toMatchObject({ possible_charges: 1, cached_retries: 1 });
  const cleanup = sql("ops/cleanup-empty-transcripts.sql");
  db.exec(cleanup);
  db.exec(cleanup);
  expect(db.prepare(review).all()).toEqual([]);
  for (const table of ["transcripts", "transcript_bodies"]) {
    expect(db.prepare("SELECT key FROM " + table + " ORDER BY key").all().map(r => r.key)).toEqual(["good", "malformed", "unknown"]);
  }
  expect(db.prepare("SELECT COUNT(*) n FROM requests").get().n).toBe(1);
});

it("retries a broken dispatcher once on a new stub and charges only the successful result", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  try {
    const first = vi.fn().mockRejectedValue(new Error("Durable Object reset because its code was updated."));
    env.DISPATCHER.get = vi.fn().mockReturnValueOnce({ dispatch: first }).mockReturnValue({ dispatch });
    dispatch.mockResolvedValue(outcome("नमस्ते"));
    const pending = getTranscript(env, ctx, "me", url, { lang: "hi" });
    await vi.waitFor(() => expect(first).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(2100);
    const { transcript } = await pending;
    await Promise.all(tasks);
    expect(transcript.text).toBe("नमस्ते");
    expect(dispatch).toHaveBeenCalledOnce();
    const original = first.mock.calls[0][0];
    expect(dispatch.mock.calls[0][0]).toMatchObject({ mergeKey: original.mergeKey, lang: "hi" });
    expect(dispatch.mock.calls[0][0].id).not.toBe(original.id);
    expect(db.prepare("SELECT transcripts FROM usage").get().transcripts).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});

it("never retries overload or an ordinary node failure", async () => {
  dispatch.mockRejectedValueOnce({ retryable: true, overloaded: true })
    .mockResolvedValueOnce({ ok: false, code: "STT_FAILED", message: "Transcription error" });
  await expect(getTranscript(env, ctx, "me", url)).rejects.toMatchObject({ code: "BUSY" });
  await expect(getTranscript(env, ctx, "me", url)).rejects.toMatchObject({ code: "STT_FAILED" });
  await Promise.all(tasks);
  expect(dispatch).toHaveBeenCalledTimes(2);
  expect(db.prepare("SELECT * FROM usage").all()).toHaveLength(0);
});

it("stops after one retry on repeated transport failure and logs a single failure", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  try {
    dispatch.mockRejectedValue({ retryable: true });
    const check = expect(getTranscript(env, ctx, "me", url)).rejects.toMatchObject({ code: "DISPATCH_INTERRUPTED" });
    await vi.waitFor(() => expect(dispatch).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(2100);
    await check;
    await Promise.all(tasks);
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(db.prepare("SELECT * FROM usage").all()).toHaveLength(0);
    expect(db.prepare("SELECT error_code FROM requests").all()).toEqual([{ error_code: "DISPATCH_INTERRUPTED" }]);
  } finally {
    vi.useRealTimers();
  }
});
