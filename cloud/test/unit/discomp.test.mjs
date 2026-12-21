import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { connect, privateTranscript } from "../../src/discomp";
import { getTranscript } from "../../src/service";
import { ownPage } from "../../src/own";
import { sessionCookie } from "../../src/session";

const token = "dk_" + "a".repeat(48);
const fleetId = "11111111-1111-4111-8111-111111111111";
const user = { id: "a", google_sub: "sub-a" };
const url = new URL("https://youtu.be/abcd1234");
const node = {
  name: "MacBook",
  online: true,
  internet_available: true,
  arch: "aarch64",
  oci: true,
  free: { vcpus: 2, memory_gib: 4, disk_gib: 8 },
};
const output = {
  meta: { id: "abc", title: "Video", platform: "YouTube" },
  language: "hi",
  source: "whisper",
  segments: [{ start: 0, end: 1, text: "private words" }],
};
const done = { state: "finished", stdout: JSON.stringify(output), stdout_truncated: false, exit_code: 0 };
function fixture(machine = node) {
  const db = new DatabaseSync(":memory:");
  for (const migration of ["0001_init", "0002_d1_storage", "0003_launch", "0004_private_fleet"]) {
    db.exec(readFileSync(new URL("../../migrations/" + migration + ".sql", import.meta.url), "utf8"));
  }
  db.exec(
    "INSERT INTO users(id,google_sub,email,created_at) VALUES('a','sub-a','a@example.com',1),('b','sub-b','b@example.com',1)",
  );
  const env = {
    PUBLIC_URL: "https://clerk.discomp.cloud",
    SESSION_SECRET: "fixture",
    DISCOMP_KEY_SECRET: btoa("x".repeat(32)),
    DISCOMP_IMAGE: "ghcr.io/fixture/clerk@aarch64=sha256:" + "a".repeat(64),
    DB: {
      prepare(sql) {
        const stmt = db.prepare(sql.replaceAll(/\?\d+/g, "?"));
        return {
          bind(...values) {
            return {
              first: async () => stmt.get(...values) ?? null,
              run: async () => stmt.run(...values),
            };
          },
        };
      },
    },
  };
  const requests = [];
  const api = vi.fn(async (endpoint, init) => {
    expect(init.headers.Authorization).toBe("Bearer " + token);
    expect(init.headers["Discomp-Google-Subject"]).toBe(user.google_sub);
    expect(init.redirect).toBe("error");
    if (endpoint.endsWith("/fleet")) return Response.json({ fleet_id: fleetId, nodes: [machine] });
    if (endpoint.endsWith("/jobs")) {
      requests.push(JSON.parse(init.body));
      return Response.json({ job_id: "9007199254740993" });
    }
    expect(endpoint).toBe("https://api.discomp.cloud/v1/jobs/9007199254740993");
    return Response.json(done);
  });
  vi.stubGlobal("fetch", api);
  return { env, db, requests, api };
}
afterEach(() => vi.unstubAllGlobals());

it("serves only this owner at the free limit and keeps the result out of shared storage", async () => {
  const { env, db, requests } = fixture();
  const ctx = { waitUntil() {} };
  db.exec("INSERT INTO usage VALUES('a',strftime('%Y-%m','now'),25,0)");
  await connect(env, user, token);
  expect(db.prepare("SELECT sealed_key FROM discomp_links").get().sealed_key).not.toContain(token);
  const result = await getTranscript(env, ctx, user.id, url.href, { lang: "hi" });
  expect(result.transcript.text).toBe("private words");
  expect((await getTranscript(env, ctx, user.id, url.href, { lang: "hi" })).cacheHit).toBe(true);
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    internet: true,
    timeout_seconds: 600,
    image: env.DISCOMP_IMAGE,
    argv: ["clerk-job", url.href, "--lang", "hi", "--max-seconds", "600"],
  });
  expect(await privateTranscript(env, { id: "b", google_sub: "sub-b" }, "key", url, undefined, 600)).toBeNull();
  expect(db.prepare("SELECT * FROM transcript_bodies").get()).toBeUndefined();
  expect(db.prepare("SELECT transcripts FROM usage").get().transcripts).toBe(25);
  const cookie = (await sessionCookie(env, user.id)).split(";")[0];
  const post = (origin) =>
    ownPage(
      env,
      new Request(env.PUBLIC_URL + "/own", {
        method: "POST",
        headers: { cookie, origin },
        body: new URLSearchParams({ action: "disconnect" }),
      }),
    );
  expect((await post("https://invalid.example")).status).toBe(403);
  expect((await post(env.PUBLIC_URL)).status).toBe(303);
  expect(db.prepare("SELECT * FROM private_jobs").get()).toBeUndefined();
});
it.each([
  { online: false },
  { internet_available: false },
  { oci: false },
  { arch: "x86_64" },
  { free: { ...node.free, memory_gib: 3 } },
])("uses the free limit for unavailable capacity %o", async (change) => {
  const { env, db, requests } = fixture({ ...node, ...change });
  await connect(env, user, token);
  db.exec("INSERT INTO usage VALUES('a',strftime('%Y-%m','now'),25,0)");
  await expect(getTranscript(env, { waitUntil() {} }, user.id, url.href)).rejects.toThrow("clerk.discomp.cloud/own");
  expect(requests).toHaveLength(0);
});
it("replays the submission UUID on a lost reply and resumes the same job after a poll failure", async () => {
  const { env, api, db, requests } = fixture();
  await connect(env, user, token);
  const run = () => privateTranscript(env, user, "key", url, "hi", 600);
  const normal = api.getMockImplementation();
  api.mockImplementationOnce(normal).mockImplementationOnce(async (...args) => {
    await normal(...args);
    throw new Error("lost");
  });
  await expect(run()).rejects.toThrow("lost");
  api.mockImplementationOnce(normal).mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(run()).rejects.toThrow("503");
  expect((await run()).transcript.text).toBe("private words");
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual(requests[1]);
  expect(db.prepare("SELECT count(*) AS n FROM private_jobs").get().n).toBe(1);
});
it("refuses a mismatched identity and truncated output", async () => {
  const { env, api, db } = fixture();
  api.mockResolvedValueOnce(new Response(null, { status: 403 }));
  await expect(connect(env, user, token)).rejects.toThrow("same Google account");
  expect(db.prepare("SELECT * FROM discomp_links").get()).toBeUndefined();
  await connect(env, user, token);
  const normal = api.getMockImplementation();
  api
    .mockImplementationOnce(normal)
    .mockImplementationOnce(normal)
    .mockResolvedValueOnce(Response.json({ ...done, stdout_truncated: true }));
  await expect(privateTranscript(env, user, "key", url, "hi", 600)).rejects.toThrow("output limit");
  expect(db.prepare("SELECT * FROM private_jobs").get()).toBeUndefined();
});

it.each([
  [66, "NO_SPEECH", "No words found"],
  [67, "TOO_LONG", "longer than your plan allows (10 min)"],
  [1, "FETCH_FAILED", "Your Discomp job failed"],
])("maps job exit code %i to %s and clears the job", async (exit_code, code, message) => {
  const { env, api, db } = fixture();
  await connect(env, user, token);
  const normal = api.getMockImplementation();
  api
    .mockImplementationOnce(normal)
    .mockImplementationOnce(normal)
    .mockResolvedValueOnce(Response.json({ ...done, stdout: "", exit_code }));
  const error = await privateTranscript(env, user, "key", url, "hi", 600).catch((e) => e);
  expect(error.code).toBe(code);
  expect(error.message).toContain(message);
  expect(db.prepare("SELECT * FROM private_jobs").get()).toBeUndefined();
});

it.each(["not json", "{}", '{"segments":[]}'])(
  "clears a terminal malformed transcript %s and redacts the error log",
  async (stdout) => {
    const { env, api, db, requests } = fixture();
    await connect(env, user, token);
    const normal = api.getMockImplementation();
    api
      .mockImplementationOnce(normal)
      .mockImplementationOnce(normal)
      .mockResolvedValueOnce(Response.json({ ...done, stdout }));
    const run = () => getTranscript(env, { waitUntil() {} }, user.id, url.href);
    await expect(run()).rejects.toThrow("invalid transcript");
    expect(db.prepare("SELECT * FROM private_jobs").get()).toBeUndefined();
    expect(db.prepare("SELECT url,key FROM requests").get()).toEqual({ url: "[private]", key: null });
    expect((await run()).transcript.text).toBe("private words");
    expect(requests[0].request_id).not.toBe(requests[1].request_id);
  },
);
it("runs a private job even when the shared node cannot reach the site", async () => {
  const { env } = fixture();
  env.UNAVAILABLE_SITES = "youtu.be";
  await connect(env, user, token);
  expect((await getTranscript(env, { waitUntil() {} }, user.id, url.href)).transcript.text).toBe("private words");
});
it("charges the shared plan once for offline fallback and stores no private job", async () => {
  const { env, db, requests } = fixture({ ...node, online: false });
  await connect(env, user, token);
  const dispatch = vi.fn(async () => ({
    ok: true,
    result: {
      meta: { ...output.meta, url: url.href },
      captions: { lang: "en", segments: [{ start: 0, end: 1, text: "shared" }] },
    },
  }));
  env.DISPATCHER = { idFromName: () => 1, get: () => ({ dispatch }) };
  env.DB.batch = async (statements) => Promise.all(statements.map((stmt) => stmt.run()));
  const tasks = [];
  const reply = await getTranscript(env, { waitUntil: (p) => tasks.push(p) }, user.id, url.href);
  await Promise.all(tasks);
  expect(reply.transcript.text).toBe("shared");
  expect(db.prepare("SELECT transcripts FROM usage").get().transcripts).toBe(1);
  expect(requests).toHaveLength(0);
  expect(db.prepare("SELECT * FROM private_jobs").get()).toBeUndefined();
});

it("requires login and offers setup to both accounts without a pilot list", async () => {
  const { env, api } = fixture();
  const get = (cookie = "") => ownPage(env, new Request(env.PUBLIC_URL + "/own", { headers: { cookie } }));
  const guest = await get();
  expect(guest.status).toBe(302);
  expect(guest.headers.get("location")).toBe("/login?next=own");
  for (const id of ["a", "b"]) {
    const page = await get((await sessionCookie(env, id)).split(";")[0]);
    expect(page.status).toBe(200);
    expect(page.headers.get("x-robots-tag")).toBe("noindex");
    expect(page.headers.get("cache-control")).toContain("no-store");
    const html = await page.text();
    expect(html).toContain("general Discomp consumer access");
    expect(html).toContain("Allow internet jobs");
    expect(html).toContain('type="password"');
  }
  expect(api).not.toHaveBeenCalled();
});

it("limits the plan to pilot users while DISCOMP_PILOT_USERS is set", async () => {
  const { env, requests } = fixture();
  await connect(env, user, token);
  const cookie = (await sessionCookie(env, user.id)).split(";")[0];
  const own = () => ownPage(env, new Request(env.PUBLIC_URL + "/own", { headers: { cookie } }));
  env.DISCOMP_PILOT_USERS = "someone-else";
  expect((await own()).status).toBe(503);
  expect(await privateTranscript(env, user, "key", url, "hi", 600)).toBeNull();
  expect(requests).toHaveLength(0);
  env.DISCOMP_PILOT_USERS = " someone-else , a ";
  expect((await own()).status).toBe(200);
  expect((await privateTranscript(env, user, "key", url, "hi", 600)).transcript.text).toBe("private words");
  env.DISCOMP_PILOT_USERS = "";
  expect((await own()).status).toBe(200);
});

it("does not enable a pilot with only one setting", async () => {
  const { env, api } = fixture();
  const request = new Request(env.PUBLIC_URL + "/own");
  for (const setting of ["DISCOMP_IMAGE", "DISCOMP_KEY_SECRET"]) {
    const disabled = { ...env, [setting]: undefined };
    expect((await ownPage(disabled, request)).status).toBe(503);
    expect(await privateTranscript(disabled, user, "key", url, undefined, 600)).toBeNull();
  }
  expect(api).not.toHaveBeenCalled();
});

it.each([
  [{ internet_available: false }, "online, but internet jobs are off. Press Allow internet jobs"],
  [{ free: { ...node.free, vcpus: 1 } }, "online, but busy or too small right now"],
  [{}, "online and ready"],
])("tells the owner how to make a machine ready %o", async (change, text) => {
  const { env } = fixture({ ...node, ...change });
  await connect(env, user, token);
  const cookie = (await sessionCookie(env, user.id)).split(";")[0];
  const html = await (await ownPage(env, new Request(env.PUBLIC_URL + "/own", { headers: { cookie } }))).text();
  expect(html).toContain("MacBook is " + text);
});

it("offers installation only to a user with no enrolled machine and escapes the machine name", async () => {
  const { env, api } = fixture({ ...node, name: "<b>Mac</b>", online: false });
  await connect(env, user, token);
  const cookie = (await sessionCookie(env, user.id)).split(";")[0];
  const request = new Request(env.PUBLIC_URL + "/own", { headers: { cookie } });
  const get = () => ownPage(env, request);
  const offline = await get();
  expect(offline.headers.get("cache-control")).toContain("no-store");
  const html = await offline.text();
  expect(html).toContain("&#60;b&#62;Mac&#60;/b&#62; is offline");
  expect(html).not.toContain("Connect a machine");
  expect(html).not.toContain(token);
  api.mockResolvedValueOnce(Response.json({ fleet_id: fleetId, nodes: [] }));
  expect(await (await get()).text()).toContain(
    "https://discomp.cloud/join",
  );
});

it("cannot decrypt a link copied to a second account", async () => {
  const { env, api, db } = fixture();
  await connect(env, user, token);
  db.exec("INSERT INTO discomp_links SELECT 'b',fleet_id,sealed_key FROM discomp_links WHERE user_id='a'");
  await expect(privateTranscript(env, { id: "b", google_sub: "sub-b" }, "key", url, undefined, 600)).rejects.toThrow();
  expect(api).toHaveBeenCalledTimes(1);
});

it("uses only one submission identity for concurrent requests", async () => {
  const { env, requests, db } = fixture();
  await connect(env, user, token);
  const run = () => privateTranscript(env, user, "key", url, undefined, 600);
  const responses = await Promise.all([run(), run(), run()]);
  expect(responses.every((r) => r.transcript.text === "private words")).toBe(true);
  expect(new Set(requests.map((job) => job.request_id)).size).toBe(1);
  expect(db.prepare("SELECT count(*) AS n FROM private_jobs").get().n).toBe(1);
});
