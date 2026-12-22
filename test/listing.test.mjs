// Run after npm run build: node --test test/listing.test.mjs. No network: yt-dlp is faked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { entryTime, listProfile } from "../dist/listing.js";

const DAY = 86400;
const now = Math.floor(Date.UTC(2026, 11, 22) / 1000);
const since = now - 30 * DAY;
const ymd = (t) => new Date(t * 1000).toISOString().slice(0, 10).replaceAll("-", "");

/** A fake yt-dlp: tabs by URL, per-video info by URL, and a log of calls. */
function fakeIo(tabs, infos = {}) {
  const calls = { flat: [], info: [] };
  return {
    calls,
    io: {
      async flat(url, limit) {
        calls.flat.push([url, limit]);
        const t = tabs[url];
        if (t instanceof Error) throw t;
        if (!t) throw new Error("ERROR: Unsupported URL");
        return { channel: "Creator", uploader_id: "@creator", entries: t.slice(0, limit) };
      },
      async info(url) {
        calls.info.push(url);
        const i = infos[url];
        if (i instanceof Error) throw i;
        return i ?? {};
      },
    },
  };
}

const video = (id, daysAgo, extra = {}) => ({
  _type: "url",
  id,
  url: `https://www.youtube.com/watch?v=${id}`,
  title: `Video ${id}`,
  timestamp: now - daysAgo * DAY,
  duration: 600,
  ...extra,
});
const short = (id) => ({ _type: "url", id, url: `https://www.youtube.com/shorts/${id}`, title: `Short ${id}` });

test("entryTime reads timestamp or upload_date", () => {
  assert.equal(entryTime({ timestamp: 1700000000.6 }), 1700000000);
  assert.equal(entryTime({ upload_date: "20261222" }), now);
  assert.equal(entryTime({ upload_date: "bad" }), undefined);
  assert.equal(entryTime({}), undefined);
});

test("merges dated videos and undated shorts, newest first, inside the window", async () => {
  const V = "https://www.youtube.com/@c/videos";
  const S = "https://www.youtube.com/@c/shorts";
  const { io, calls } = fakeIo(
    {
      [V]: [video("v1", 2), video("v2", 20), video("v3", 45)],
      [S]: [short("s1"), short("s2"), short("s3"), short("s4"), short("s5"), short("s6"), short("s7")],
    },
    {
      "https://www.youtube.com/shorts/s1": { upload_date: ymd(now - 1 * DAY), duration: 30 },
      "https://www.youtube.com/shorts/s2": { upload_date: ymd(now - 10 * DAY), duration: 40 },
      "https://www.youtube.com/shorts/s3": { upload_date: ymd(now - 29 * DAY), duration: 50 },
      "https://www.youtube.com/shorts/s4": { upload_date: ymd(now - 31 * DAY) },
      "https://www.youtube.com/shorts/s5": { upload_date: ymd(now - 33 * DAY) },
      "https://www.youtube.com/shorts/s6": { upload_date: ymd(now - 40 * DAY) },
      "https://www.youtube.com/shorts/s7": { upload_date: ymd(now - 50 * DAY) },
    },
  );
  const r = await listProfile([V, S], since, 20, io);
  assert.deepEqual(r.entries.map((e) => e.id), ["s1", "v1", "s2", "v2", "s3"]);
  assert.equal(r.entries[0].duration, 30);
  assert.equal(r.title, "Creator");
  assert.equal(r.undated, 0);
  assert.deepEqual(r.warnings, []);
  // Lookups stop after the first group that is wholly older than the window (s4..s6): s7 is never fetched.
  assert.deepEqual(calls.info, [1, 2, 3, 4, 5, 6].map((n) => `https://www.youtube.com/shorts/s${n}`));
});

test("a pinned old video at the top does not stop the lookups", async () => {
  const S = "https://www.youtube.com/@c/shorts";
  const { io } = fakeIo(
    { [S]: [short("old"), short("a"), short("b")] },
    {
      "https://www.youtube.com/shorts/old": { upload_date: ymd(now - 400 * DAY) },
      "https://www.youtube.com/shorts/a": { upload_date: ymd(now - 3 * DAY) },
      "https://www.youtube.com/shorts/b": { upload_date: ymd(now - 4 * DAY) },
    },
  );
  const r = await listProfile([S], since, 20, io);
  assert.deepEqual(r.entries.map((e) => e.id), ["a", "b"]);
});

test("dated TikTok entries with a pinned old video keep all recent ones", async () => {
  const T = "https://www.tiktok.com/@c";
  const tt = (id, daysAgo) => ({ id, url: `https://www.tiktok.com/@c/video/${id}`, timestamp: now - daysAgo * DAY, duration: 20 });
  const { io, calls } = fakeIo({ [T]: [tt("p1", 300), tt("p2", 200), tt("p3", 100), tt("n1", 1), tt("n2", 5)] });
  const r = await listProfile([T], since, 20, io);
  assert.deepEqual(r.entries.map((e) => e.id), ["n1", "n2"]);
  assert.equal(calls.info.length, 0);
});

test("respects the limit and keeps the newest", async () => {
  const V = "https://www.youtube.com/@c/videos";
  const { io, calls } = fakeIo({ [V]: [video("a", 1), video("b", 2), video("c", 3), video("d", 4)] });
  const r = await listProfile([V], since, 2, io);
  assert.deepEqual(r.entries.map((e) => e.id), ["a", "b"]);
  assert.deepEqual(calls.flat, [[V, 2]]);
});

test("a failed lookup is counted as undated and left out", async () => {
  const S = "https://www.youtube.com/@c/shorts";
  const { io } = fakeIo(
    { [S]: [short("a"), short("b")] },
    { "https://www.youtube.com/shorts/a": new Error("HTTP Error 429"), "https://www.youtube.com/shorts/b": { upload_date: ymd(now - DAY) } },
  );
  const r = await listProfile([S], since, 20, io);
  assert.deepEqual(r.entries.map((e) => e.id), ["b"]);
  assert.equal(r.undated, 1);
});

test("one failed tab gives a warning; all failed tabs throw the first error", async () => {
  const V = "https://www.youtube.com/@c/videos";
  const S = "https://www.youtube.com/@c/shorts";
  const ok = fakeIo({ [V]: [video("a", 1)], [S]: new Error("ERROR: HTTP Error 429: Too Many Requests") });
  const r = await listProfile([V, S], since, 20, ok.io);
  assert.deepEqual(r.entries.map((e) => e.id), ["a"]);
  assert.match(r.warnings[0], /\/@c\/shorts: .*429/);
  const bad = fakeIo({ [V]: new Error("first"), [S]: new Error("second") });
  await assert.rejects(listProfile([V, S], since, 20, bad.io), /first/);
});

test("drops playlist entries, entries without a link, and duplicates across tabs", async () => {
  const V = "https://www.youtube.com/@c/videos";
  const S = "https://www.youtube.com/@c/shorts";
  const { io } = fakeIo({
    [V]: [{ _type: "playlist", id: "pl" }, { id: "nolink" }, video("a", 1)],
    [S]: [{ ...video("a", 1), url: "https://www.youtube.com/shorts/a" }],
  });
  const r = await listProfile([V, S], since, 20, io);
  assert.deepEqual(r.entries.map((e) => e.id), ["a"]);
});
