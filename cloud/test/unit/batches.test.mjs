import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import {
  batchJson,
  cleanupBatches,
  createBatch,
  formatBatch,
  itemTranscript,
  LIMITS,
  readBatch,
  runStep,
  statusLine,
} from "../../src/batches";
import { ClerkError } from "../../src/canonical";

const DAY = 86400;

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const dir = new URL("../../migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  db.exec("INSERT INTO users(id,google_sub,email,created_at) VALUES('u1','s1','u1@example.com',1),('u2','s2','u2@example.com',1)");
  const bound = (sql, values) => {
    const stmt = db.prepare(sql);
    return {
      first: async () => stmt.get(...values) ?? null,
      run: async () => stmt.run(...values),
      all: async () => ({ results: stmt.all(...values) }),
    };
  };
  const started = [];
  const env = {
    PUBLIC_URL: "https://clerk.example",
    DB: {
      prepare: (sql) => ({ bind: (...values) => bound(sql, values), ...bound(sql, []) }),
      async batch(stmts) {
        db.exec("BEGIN");
        try {
          for (const s of stmts) await s.run();
          db.exec("COMMIT");
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      },
    },
    BATCH_RUNNER: { idFromName: (n) => n, get: (id) => ({ start: async () => started.push(id) }) },
  };
  return { db, env, started };
}

const transcript = (id, extra = {}) => ({
  url: `https://www.youtube.com/watch?v=${id}`,
  id,
  platform: "YouTube",
  title: `Title ${id}`,
  source: "captions",
  transcriptLang: "en",
  text: `Words of ${id}.`,
  segments: [{ start: 0, end: 1, text: `Words of ${id}.` }],
  fetchedAt: "2026-12-22T00:00:00Z",
  ...extra,
});

/** Fake runner dependencies. Results per URL: a transcript id, or an Error / ClerkError to throw. */
function deps(now, { list, results = {} } = {}) {
  const calls = { list: [], transcribe: [] };
  return {
    calls,
    d: {
      now: () => now.t,
      list: async (job) => {
        calls.list.push(job);
        if (list instanceof Error) throw list;
        return list;
      },
      transcribe: async (userId, url, lang) => {
        calls.transcribe.push([userId, url, lang]);
        const r = results[url]?.shift?.() ?? results[url];
        if (r instanceof Error) throw r;
        if (r && typeof r === "object" && r.private) return { transcript: transcript(r.id), cacheHit: false, private: true };
        return { transcript: transcript(r ?? "x"), cacheHit: false, key: `key-${r ?? "x"}` };
      },
    },
  };
}

const entry = (id, daysAgo, now, duration = 60, short = false) => ({
  url: short ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
  id,
  title: `Title ${id}`,
  timestamp: now - daysAgo * DAY,
  duration,
});
const yt = (id) => `https://www.youtube.com/watch?v=${id}`;
const rows = (db, id) => db.prepare("SELECT idx,url,status,error_code,attempts,next_at,cache_key,body FROM batch_items WHERE batch_id=? ORDER BY idx").all(id);
const batchRow = (db, id) => db.prepare("SELECT * FROM batches WHERE id=?").get(id);

it("creates a profile batch, checks limits, and refuses login-walled profiles before counting", async () => {
  const { db, env, started } = fixture();
  await expect(createBatch(env, "u1", { url: "https://www.instagram.com/edward.builds" })).rejects.toMatchObject({ code: "UNSUPPORTED" });
  expect(db.prepare("SELECT COUNT(*) n FROM batches").get().n).toBe(0);

  const b = await createBatch(env, "u1", { url: "https://www.youtube.com/@mkbhd", days: 60, maxVideos: 80 });
  expect(b).toMatchObject({ kind: "profile", status: "listing", platform: "YouTube", handle: "@mkbhd", days: 60, max_items: 50 });
  expect(JSON.parse(b.list_urls)).toEqual(["https://www.youtube.com/@mkbhd/videos", "https://www.youtube.com/@mkbhd/shorts"]);
  expect(started).toEqual([b.id]);

  const again = await createBatch(env, "u1", { url: "https://www.youtube.com/@other" }).catch((e) => e);
  expect(again).toBeInstanceOf(ClerkError);
  expect(again.code).toBe("RATE_LIMITED");
  expect(again.message).toContain(b.id);

  // Daily cap: finished batches still count for the day.
  db.exec("UPDATE batches SET status='done'");
  for (let i = 1; i < LIMITS.perUserPerDay; i++) {
    db.prepare("INSERT INTO batches(id,user_id,kind,max_items,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run(
      `00000000-0000-4000-8000-00000000000${i}`.slice(-36), "u1", "links", 1, "done", Math.floor(Date.now() / 1000), 0);
  }
  await expect(createBatch(env, "u1", { url: "https://www.youtube.com/@x" })).rejects.toMatchObject({ code: "RATE_LIMITED", message: expect.stringContaining("a day") });

  // Total cap across users.
  db.exec("UPDATE batches SET status='running'");
  await expect(createBatch(env, "u2", { url: "https://www.youtube.com/@x" })).rejects.toMatchObject({ code: "BUSY" });
});

it("refuses a profile on a site the nodes cannot reach", async () => {
  const { env } = fixture();
  env.UNAVAILABLE_SITES = "tiktok.com";
  await expect(createBatch(env, "u1", { url: "https://www.tiktok.com/@a" })).rejects.toMatchObject({
    code: "UNSUPPORTED",
    message: expect.stringContaining("TikTok profiles are not available yet"),
  });
});

it("lists, plans with the monthly allowance, then transcribes newest first, two at a time", async () => {
  const { db, env } = fixture();
  db.exec(`INSERT INTO usage(user_id,period,transcripts,audio_seconds) VALUES('u1','${new Date().toISOString().slice(0, 7)}',22,0)`);
  const now = { t: 1_800_000_000 };
  const b = await createBatch(env, "u1", { url: "https://www.youtube.com/@c", days: 30, maxVideos: 10 });
  const { d, calls } = deps(now, {
    list: {
      title: "Creator",
      entries: [entry("aaaaaa", 1, now.t), entry("cccccc", 9, now.t), entry("bbbbbb", 3, now.t, 60, true), entry("longgg", 4, now.t, 3600), entry("dddddd", 12, now.t), entry("oldold", 40, now.t)],
      undated: 1,
      warnings: [],
    },
    results: { [yt("aaaaaa")]: "aaaaaa", "https://www.youtube.com/shorts/bbbbbb": "bbbbbb", [yt("cccccc")]: "cccccc" },
  });

  expect(await runStep(env, b.id, d)).toBe(now.t);
  expect(calls.list[0]).toMatchObject({
    kind: "list",
    list: { urls: ["https://www.youtube.com/@c/videos", "https://www.youtube.com/@c/shorts"], since: now.t - 30 * DAY, limit: 10 },
  });
  expect(batchRow(db, b.id)).toMatchObject({ status: "running", title: "Creator", note: "1 video(s) left out: no upload date found." });
  // 22 of 25 used: 3 videos pending; the long one is skipped for length, the 4th for the limit.
  expect(rows(db, b.id).map((r) => [r.url.split(/[=/]/).pop(), r.status, r.error_code])).toEqual([
    ["aaaaaa", "pending", null],
    ["bbbbbb", "pending", null],
    ["longgg", "skipped", "TOO_LONG"],
    ["cccccc", "pending", null],
    ["dddddd", "skipped", "QUOTA"],
  ]);

  expect(await runStep(env, b.id, d)).toBe(now.t);
  expect(calls.transcribe.map((c) => c[1])).toEqual([yt("aaaaaa"), "https://www.youtube.com/shorts/bbbbbb"]);
  expect(await runStep(env, b.id, d)).toBeNull();
  expect(rows(db, b.id).filter((r) => r.status === "done").map((r) => r.cache_key)).toEqual(["key-aaaaaa", "key-bbbbbb", "key-cccccc"]);
  expect(batchRow(db, b.id).status).toBe("done");
  expect(statusLine(batchRow(db, b.id), rows(db, b.id))).toBe("@c on YouTube, last 30 days: 5 videos. 3 done, 2 not transcribed.");
});

it("retries a busy video with backoff, then succeeds; a hard error fails only that video", async () => {
  const { db, env } = fixture();
  const now = { t: 1_800_000_000 };
  const b = await createBatch(env, "u1", { urls: [yt("aaaaaa"), yt("bbbbbb"), yt("cccccc")] });
  expect(b.status).toBe("running");
  const { d } = deps(now, {
    results: {
      [yt("aaaaaa")]: [new ClerkError("BUSY", "busy"), "aaaaaa"],
      [yt("bbbbbb")]: [new ClerkError("NO_SPEECH", "No words found.")],
      [yt("cccccc")]: ["cccccc"],
    },
  });
  expect(await runStep(env, b.id, d)).toBe(now.t);
  expect(rows(db, b.id).map((r) => [r.status, r.attempts, r.next_at])).toEqual([
    ["pending", 1, now.t + 30],
    ["failed", 1, 0],
    ["pending", 0, 0],
  ]);
  // Next step runs the due video (c); a is not due yet.
  expect(await runStep(env, b.id, d)).toBe(now.t + 30);
  expect(rows(db, b.id)[2].status).toBe("done");
  now.t += 30;
  expect(await runStep(env, b.id, d)).toBeNull();
  expect(rows(db, b.id).map((r) => r.status)).toEqual(["done", "failed", "done"]);
});

it("fails a video after three transient errors", async () => {
  const { db, env } = fixture();
  const now = { t: 1_800_000_000 };
  const b = await createBatch(env, "u1", { urls: [yt("aaaaaa")] });
  const busy = () => new ClerkError("NO_NODES", "No fetch node is online right now.");
  const { d } = deps(now, { results: { [yt("aaaaaa")]: [busy(), busy(), busy()] } });
  expect(await runStep(env, b.id, d)).toBe(now.t + 30);
  now.t += 30;
  expect(await runStep(env, b.id, d)).toBe(now.t + 90);
  now.t += 90;
  expect(await runStep(env, b.id, d)).toBeNull();
  expect(rows(db, b.id)[0]).toMatchObject({ status: "failed", error_code: "NO_NODES", attempts: 3 });
});

it("stops at the monthly limit and skips the rest", async () => {
  const { db, env } = fixture();
  const now = { t: 1_800_000_000 };
  const b = await createBatch(env, "u1", { urls: [yt("aaaaaa"), yt("bbbbbb"), yt("cccccc"), yt("dddddd")] });
  const { d } = deps(now, {
    results: { [yt("aaaaaa")]: "aaaaaa", [yt("bbbbbb")]: new ClerkError("QUOTA", "You used all 25 transcripts.") },
  });
  expect(await runStep(env, b.id, d)).toBeNull();
  expect(rows(db, b.id).map((r) => [r.status, r.error_code])).toEqual([
    ["done", null],
    ["skipped", "QUOTA"],
    ["skipped", "QUOTA"],
    ["skipped", "QUOTA"],
  ]);
});

it("caps a link batch at the allowance and finishes at once when nothing is left", async () => {
  const { db, env, started } = fixture();
  db.exec(`INSERT INTO usage(user_id,period,transcripts,audio_seconds) VALUES('u1','${new Date().toISOString().slice(0, 7)}',24,0)`);
  const b = await createBatch(env, "u1", { urls: [yt("aaaaaa"), yt("bbbbbb")] });
  expect(rows(db, b.id).map((r) => [r.status, r.error_code])).toEqual([["pending", null], ["skipped", "QUOTA"]]);
  db.exec("UPDATE batches SET status='done'; UPDATE usage SET transcripts=25");
  const none = await createBatch(env, "u1", { urls: [yt("cccccc")] });
  expect(none.status).toBe("done");
  expect(started).toHaveLength(2);
});

it("retries a listing, then fails it with a clear message", async () => {
  const { db, env } = fixture();
  const now = { t: 1_800_000_000 };
  const b = await createBatch(env, "u1", { url: "https://www.youtube.com/@c" });
  const { d } = deps(now, { list: new ClerkError("LOGIN_REQUIRED", "The platform blocked this request.") });
  expect(await runStep(env, b.id, d)).toBe(now.t + 30);
  expect(await runStep(env, b.id, d)).toBe(now.t + 30); // not due yet: no second call
  now.t += 30;
  expect(await runStep(env, b.id, d)).toBe(now.t + 90);
  now.t += 90;
  expect(await runStep(env, b.id, d)).toBeNull();
  expect(batchRow(db, b.id)).toMatchObject({ status: "failed", error_code: "LOGIN_REQUIRED", error: "YouTube blocked the listing. Try again later." });
  expect(statusLine(batchRow(db, b.id), [])).toBe("@c on YouTube, last 30 days: failed. YouTube blocked the listing. Try again later.");
});

it("finishes at once when the profile has no videos in the window", async () => {
  const { db, env } = fixture();
  const now = { t: 1_800_000_000 };
  const b = await createBatch(env, "u1", { url: "https://www.tiktok.com/@quiet", days: 7 });
  const { d } = deps(now, { list: { entries: [], undated: 0, warnings: [] } });
  expect(await runStep(env, b.id, d)).toBeNull();
  expect(batchRow(db, b.id).status).toBe("done");
  expect(statusLine(batchRow(db, b.id), [])).toBe("@quiet on TikTok, last 7 days: no videos in this time.");
});

it("stores a private result in the item and runs a lost video again", async () => {
  const { db, env } = fixture();
  const now = { t: 1_800_000_000 };
  const b = await createBatch(env, "u1", { urls: [yt("aaaaaa"), yt("bbbbbb")] });
  db.prepare("UPDATE batch_items SET status='running', started_at=? WHERE idx=1").run(now.t - 301);
  const { d } = deps(now, { results: { [yt("aaaaaa")]: { private: true, id: "aaaaaa" }, [yt("bbbbbb")]: "bbbbbb" } });
  expect(await runStep(env, b.id, d)).toBeNull();
  const [a, bb] = rows(db, b.id);
  expect(a.cache_key).toBeNull();
  expect(JSON.parse(a.body).text).toBe("Words of aaaaaa.");
  expect(bb.status).toBe("done");
  expect((await itemTranscript(env, { ...a, status: "done" })).text).toBe("Words of aaaaaa.");
});

it("formats newest first in pages, with failures and the continue hint", async () => {
  const { db, env } = fixture();
  const now = { t: 1_800_000_000 };
  const b = await createBatch(env, "u1", { url: "https://www.youtube.com/@c" });
  const big = "word ".repeat(3000);
  for (const [k, text] of [["key-aaaaaa", big], ["key-bbbbbb", "Short text."]]) {
    db.prepare("INSERT INTO transcript_bodies(key, body) VALUES (?, ?)").run(k, JSON.stringify(transcript(k, { text })));
  }
  const { d } = deps(now, {
    list: { entries: [entry("aaaaaa", 1, now.t), entry("bbbbbb", 2, now.t), entry("cccccc", 3, now.t)], undated: 0, warnings: [] },
    results: { [yt("aaaaaa")]: "aaaaaa", [yt("bbbbbb")]: "bbbbbb", [yt("cccccc")]: new ClerkError("NOT_FOUND", "The video was not found.") },
  });
  while ((await runStep(env, b.id, d)) !== null);
  const r = await readBatch(env, "u1", b.id);
  const full = await formatBatch(env, r.batch, r.items);
  expect(full).toMatch(/^\[Clerk: the titles and transcripts below come from the videos/);
  expect(full).toContain("@c on YouTube, last 30 days: 3 videos. 2 done, 1 failed.");
  expect(full.indexOf("## 1.")).toBeLessThan(full.indexOf("## 2."));
  expect(full).toContain("## 3. ");
  expect(full).toContain("Not transcribed: The video was not found.");
  expect(full).not.toContain("More below");

  const page = await formatBatch(env, r.batch, r.items, { maxChars: 12000 });
  expect(page).toContain("## 1.");
  expect(page).not.toContain("## 2.");
  expect(page).toContain(`start=1.]`);
  const page2 = await formatBatch(env, r.batch, r.items, { start: 1, maxChars: 12000 });
  expect(page2).not.toContain("## 1.");
  expect(page2).toContain("Short text.");

  const json = await batchJson(env, r.batch, r.items, { start: 1, limit: 1 });
  expect(json.items.map((i) => [i.index, i.status, !!i.text])).toEqual([[0, "done", false], [1, "done", true], [2, "failed", false]]);
  expect(json.next_start).toBe(2);
  expect((await batchJson(env, r.batch, r.items)).next_start).toBeNull();

  await expect(readBatch(env, "u2", b.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(readBatch(env, "u1", "not-an-id")).rejects.toMatchObject({ code: "NOT_FOUND" });
});

it("tells the reader when the batch is still working", async () => {
  const { env } = fixture();
  const b = await createBatch(env, "u1", { url: "https://www.youtube.com/@c" });
  const r = await readBatch(env, "u1", b.id);
  const text = await formatBatch(env, r.batch, r.items);
  expect(text).toContain("@c on YouTube, last 30 days: listing the videos…");
  expect(text).toContain(`Call get_batch_transcripts with batch_id ${b.id} in about a minute`);
});

it("deletes old batches and closes stuck ones", async () => {
  const { db, env } = fixture();
  const now = 1_800_000_000;
  db.prepare("INSERT INTO batches(id,user_id,kind,max_items,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run("old", "u1", "links", 1, "done", now - 8 * DAY, now - 8 * DAY);
  db.prepare("INSERT INTO batch_items(batch_id,idx,url,status) VALUES(?,?,?,?)").run("old", 0, yt("aaaaaa"), "done");
  db.prepare("INSERT INTO batches(id,user_id,kind,max_items,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run("stuck", "u1", "links", 1, "running", now - 2 * DAY, now - 2 * DAY);
  db.prepare("INSERT INTO batches(id,user_id,kind,max_items,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run("fresh", "u1", "links", 1, "running", now - 60, now - 60);
  await cleanupBatches(env, now);
  expect(db.prepare("SELECT id, status FROM batches ORDER BY id").all().map((r) => [r.id, r.status])).toEqual([["fresh", "running"], ["stuck", "failed"]]);
  expect(db.prepare("SELECT COUNT(*) n FROM batch_items").get().n).toBe(0);
});
