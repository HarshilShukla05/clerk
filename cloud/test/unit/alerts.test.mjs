import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runMonitor } from "../../src/alerts";

const day = 86400, midnight = 21000 * day;
let env, db, sent, open, nodes;
beforeEach(() => {
  db = new DatabaseSync(":memory:");
  const dir = new URL("../../migrations/", import.meta.url);
  for (const path of readdirSync(dir).sort()) db.exec(readFileSync(new URL(path, dir), "utf8"));
  nodes = [{ id: "trinity" }];
  env = {
    MONITORED_NODE: "trinity", CLERK_ISSUES_TOKEN: "test-secret",
    DISPATCHER: { idFromName: name => name, get: () => ({ status: async () => ({ nodes }) }) },
    DB: { prepare(query) {
      const stmt = db.prepare(query);
      let params = {};
      return {
        bind(...args) {
          params = Object.fromEntries(args.map((value, i) => [i + 1, value]));
          return this;
        },
        first: async () => stmt.get(params),
        run: async () => stmt.run(params),
        all: async () => ({ results: stmt.all(params) }),
      };
    } },
  };
  sent = [];
  open = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    expect(url).toMatch(/^https:\/\/api\.github\.com\/repos\/HarshilShukla05\/clerk\/issues/);
    expect(init.headers.Authorization).toBe("Bearer test-secret");
    expect(init.redirect).toBe("error");
    if (init.method === "GET") return Response.json(open);
    const message = JSON.parse(init.body);
    sent.push({ url, ...message });
    if (message.title) open.push({ title: message.title, number: sent.length });
    return Response.json({ number: sent.length }, { status: 201 });
  }));
});
afterEach(() => { db.close(); vi.unstubAllGlobals(); });

function request(code, when) {
  db.prepare("INSERT INTO requests(id,user_id,url,ok,error_code,created_at) VALUES(?,?,?,?,?,?)")
    .run(crypto.randomUUID(), "secret-user", "https://private.instagram.com/reel/private-id?secret-key", code ? 0 : 1, code, when);
}

it("runs only with the opt-in secret, stays quiet on no traffic and excludes refusals", async () => {
  await runMonitor({}, midnight);
  await runMonitor(env, midnight);
  for (const code of ["QUOTA", "BAD_URL", "LOGIN_REQUIRED", "NO_SPEECH", "private@example.org"]) request(code, midnight + 1);
  await runMonitor(env, midnight + 300);
  await runMonitor(env, midnight + day);
  expect(fetch).not.toHaveBeenCalled();
});

it("alerts once per outage even on overlapping deliveries, then reports recovery in that issue", async () => {
  nodes = [{ id: "another-node" }];
  await Promise.all([runMonitor(env, midnight), runMonitor(env, midnight)]);
  await runMonitor(env, midnight + 300);
  expect(sent).toHaveLength(1);
  expect(sent[0].title).toContain("offline");
  nodes.push({ id: "trinity" });
  await runMonitor(env, midnight + 600);
  await runMonitor(env, midnight + 900);
  expect(sent).toHaveLength(2);
  expect(sent[1].url).toMatch(/issues\/1\/comments$/);
  expect(sent[1].body).toContain("reconnected");
});

it("alerts at three service failures and 25 percent, then clears once the window expires", async () => {
  for (let n = 0; n < 9; n++) request(null, midnight + 1);
  for (let n = 0; n < 3; n++) request("TIMEOUT", midnight + 1);
  request("NO_SPEECH", midnight + 1);
  await runMonitor(env, midnight + 300);
  await runMonitor(env, midnight + 600);
  expect(sent).toHaveLength(1);
  expect(sent[0].body).toContain("3 service failures in 12");
  await runMonitor(env, midnight + 1200);
  expect(sent[1].body).toContain("cleared");
});

it("groups each UTC day privately and skips open tasks on repeats", async () => {
  request("FETCH_FAILED", midnight - 7 * day - 1);
  request("BUSY", midnight - day - 1);
  request("BUSY", midnight - 3600);
  request("FETCH_FAILED", midnight - day);
  request("FETCH_FAILED", midnight - 1);
  request("private-token", midnight - 1);
  request("FETCH_FAILED", midnight);
  request("STT_FAILED", midnight + 1);
  await runMonitor(env, midnight);
  expect(sent).toHaveLength(1);
  expect(sent[0].body).toContain("2 service failure");
  expect(sent[0].title).toContain("instagram.com · FETCH_FAILED");
  await runMonitor(env, midnight + day);
  expect(sent).toHaveLength(2);
  expect(sent[1].title).toContain("STT_FAILED");
  expect(JSON.stringify(sent)).not.toMatch(/private|secret|reel|@/);
});

it("retries failed deliveries on the next tick without echoing a GitHub error body", async () => {
  nodes = [];
  fetch.mockResolvedValueOnce(new Response("sensitive detail", { status: 403 }));
  await expect(runMonitor(env, midnight)).rejects.toThrow(/^Clerk monitoring check failed/);
  await runMonitor(env, midnight + 300);
  expect(sent).toHaveLength(1);
});

it("bounds the daily burst and resumes without duplicate tickets", async () => {
  for (const code of ["INTERNAL", "BUSY", "TIMEOUT", "STT_FAILED"]) request(code, midnight - 3600);
  await runMonitor(env, midnight);
  expect(sent).toHaveLength(3);
  await runMonitor(env, midnight + 300);
  expect(new Set(sent.map(m => m.title)).size).toBe(4);
  expect(sent).toHaveLength(4);
});

it("finds an incident if GitHub accepted the POST but the response was lost", async () => {
  nodes = [];
  fetch.mockImplementationOnce(async (_, init) => {
    open.push({ title: JSON.parse(init.body).title, number: 41 });
    throw new Error("timeout");
  });
  await expect(runMonitor(env, midnight)).rejects.toThrow("monitoring check failed");
  await runMonitor(env, midnight + 300);
  expect(sent).toHaveLength(0);
  nodes.push({ id: "trinity" });
  await runMonitor(env, midnight + 600);
  expect(sent[0].url).toMatch(/issues\/41\/comments$/);
});

it("keeps an older open task when the pattern returns after a quiet week", async () => {
  request("INTERNAL", midnight - 1);
  await runMonitor(env, midnight);
  request("INTERNAL", midnight + 8 * day - 1);
  await runMonitor(env, midnight + 8 * day);
  expect(sent).toHaveLength(1);
});
