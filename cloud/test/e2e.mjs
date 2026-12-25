// End-to-end: DCR -> consent -> (fake) Google -> token -> MCP tools, through a real fetch node.
import crypto from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE = process.env.BASE || "http://127.0.0.1:8787";
const WHO = process.env.WHO || "alice";
const jar = new Map();
const keepCookies = (res) => {
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [kv] = c.split(";");
    const i = kv.indexOf("=");
    const v = kv.slice(i + 1);
    if (/Max-Age=0/i.test(c)) jar.delete(kv.slice(0, i));
    else jar.set(kv.slice(0, i), v);
  }
};
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
async function go(url, init = {}) {
  const res = await fetch(url, { ...init, redirect: "manual", headers: { ...(init.headers || {}), cookie: cookieHeader() } });
  keepCookies(res);
  return res;
}
const assert = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } console.log("ok -", m); };

// 1. Register a client (DCR)
const redirect = "http://127.0.0.1:9999/callback";
const reg = await (await fetch(`${BASE}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ client_name: "E2E Test Client", redirect_uris: [redirect], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }) })).json();
assert(reg.client_id, "dynamic client registration");

// 2. Authorize with PKCE
const verifier = crypto.randomBytes(32).toString("base64url");
const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
const a = new URL(`${BASE}/authorize`);
Object.entries({ response_type: "code", client_id: reg.client_id, redirect_uri: redirect, scope: "transcripts", state: "st123",
  code_challenge: challenge, code_challenge_method: "S256", resource: `${BASE}/mcp` }).forEach(([k, v]) => a.searchParams.set(k, v));
let res = await go(a.toString());
const html = await res.text();
assert(res.status === 200 && html.includes("Connect E2E Test Client to Clerk"), "consent page shows the client name");
assert(res.headers.get("x-frame-options") === "DENY" || /frame-ancestors 'none'/.test(res.headers.get("content-security-policy") || ""), "consent page cannot be framed");
const handle = html.match(/name="handle" value="([^"]+)"/)[1];

// 3. Approve -> Google -> callback
res = await go(`${BASE}/authorize`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ handle, decision: "approve" }) });
assert(res.status === 302 && res.headers.get("location").startsWith("http://127.0.0.1:8899/auth"), "approve redirects to Google");
const gAuth = new URL(res.headers.get("location"));
gAuth.searchParams.set("login_hint", WHO);
res = await go(gAuth.toString());
const cb = res.headers.get("location");
assert(cb.includes("/oauth/google/callback"), "Google redirects back to Clerk");
res = await go(cb);
const back = new URL(res.headers.get("location"));
assert(back.origin + back.pathname === redirect && back.searchParams.get("state") === "st123" && back.searchParams.get("code"), "Clerk redirects to the client with a code");

// 4. Token
const tok = await (await fetch(`${BASE}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ grant_type: "authorization_code", code: back.searchParams.get("code"), redirect_uri: redirect, client_id: reg.client_id, code_verifier: verifier, resource: `${BASE}/mcp` }) })).json();
assert(tok.access_token && tok.refresh_token, "token exchange returns access and refresh tokens");

// 5. MCP
const client = new Client({ name: "e2e", version: "1" });
await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${tok.access_token}` } } }));
const listedTools = (await client.listTools()).tools;
const tools = listedTools.map(t => t.name);
assert(listedTools.every(t => t.outputSchema?.type === "object"), "all tools advertise an object output schema");
assert(tools.includes("get_transcript") && tools.includes("search_transcript") && tools.includes("account_status"), `tools listed: ${tools.join(", ")}`);

const call = async (name, args) => {
  const t0 = Date.now();
  const r = await client.callTool({ name, arguments: args });
  return { ms: Date.now() - t0, isError: !!r.isError, data: r.structuredContent, text: r.content.map((c) => c.text).join("\n") };
};

let r = await call("account_status", {});
assert(!r.isError && r.text.includes(`${WHO}@example.com`) && r.text.includes("Free"), "account_status shows the Google account and plan");

r = await call("get_transcript", { url: "https://example.com/video.mp4" });
assert(r.isError && r.data?.error.code === "UNSUPPORTED" && r.text.includes("UNSUPPORTED"), "unsupported site is refused");

r = await call("get_transcript", { url: "http://localhost/x" });
assert(r.isError && r.data?.error.code === "BAD_URL" && r.text.includes("BAD_URL"), "private address is refused");

for (const extra of (process.env.URLS || "").split(",").filter(Boolean)) {
  const [u, expect] = extra.split("=>");
  r = await call("get_transcript", { url: u.trim() });
  console.log(`   [${r.ms} ms] ${u} -> ${r.isError ? "ERROR " : ""}${r.text.slice(0, 220).replace(/\n/g, " | ")}`);
  if (expect) assert(r.text.includes(expect.trim()), `result for ${u} contains "${expect.trim()}"`);
  const again = await call("get_transcript", { url: u.trim() + (u.includes("?") ? "&" : "?") + "utm_source=share" });
  if (!r.isError) assert(!again.isError && again.ms < r.ms, `second request hits the cache (${again.ms} ms vs ${r.ms} ms)`);
}

if (process.env.MERGE_URL) {
  const u = process.env.MERGE_URL;
  const [a, b, c] = await Promise.all([call("get_transcript", { url: u }), call("get_transcript", { url: u }), call("get_transcript", { url: u })]);
  console.log(`   merged calls: ${a.ms} / ${b.ms} / ${c.ms} ms`);
  for (const x of [a, b, c]) console.log("   ->", x.isError, x.text.slice(0, 160).replace(/\n/g, " | "));
  assert(!a.isError && !b.isError && !c.isError && a.text === b.text && b.text === c.text, "three requests at once for one new video all succeed");
}

if (process.env.PAR_URLS) {
  const urls = process.env.PAR_URLS.split(",");
  const rs = await Promise.all(urls.map((u) => call("get_transcript", { url: u })));
  rs.forEach((x, i) => console.log(`   parallel ${i}: ${x.ms} ms ${x.isError ? "ERROR " : ""}${x.text.split("## Transcript")[1]?.trim().slice(0, 80)}`));
  assert(rs.every((x) => !x.isError), `${urls.length} different videos at once all succeed`);
}

if (process.env.PROFILE) {
  // Needs test/fake-list-node.mjs as the only node (fixed channel, captions after DELAY_MS).
  assert(["transcribe_profile", "transcribe_videos", "get_batch_transcripts"].every((t) => tools.includes(t)), "batch tools listed");
  r = await call("transcribe_profile", { url: "https://www.instagram.com/edward.builds?evlk=MW9jdzdodTF6YmU4aw%3D%3D" });
  assert(r.isError && r.text.includes("Instagram shows a profile's posts only to logged-in users") && r.text.includes("UNSUPPORTED"), "Instagram profile: clear refusal with the links path");
  r = await call("transcribe_profile", { url: "https://www.youtube.com/@fake", days: 30, max_videos: 10, wait_seconds: 0 });
  console.log(`   [${r.ms} ms] ${r.text.split("\n").slice(2, 5).join(" | ")}`);
  const id = r.data?.batch_id;
  assert(!r.isError && id, "transcribe_profile starts a batch and returns its batch_id");
  let text = r.text;
  let data = r.data;
  for (let i = 0; i < 30 && !["done", "failed"].includes(data.status); i++) {
    await new Promise((res) => setTimeout(res, 2000));
    const progress = await call("get_batch_transcripts", { batch_id: id });
    text = progress.text;
    data = progress.data;
  }
  assert(data.counts.total === 5 && data.counts.done === 3 && data.counts.skipped === 2, "structured counts describe complete and skipped outcomes");
  assert(text.includes("@fake on YouTube, last 30 days: 5 videos."), "the listing kept the 5 videos of the last 30 days");
  assert(data.items.filter(i => i.status === "done").every(i => i.text && i.source === "captions"), "batch transcripts are machine-readable source text");
  console.log("   " + text.split("\n").slice(2, 3).join(""));
  assert(text.includes("5 videos. 3 done, 2 not transcribed."), "3 videos transcribed; 2 over the Free plan length skipped");
  assert(text.indexOf("vid000001a") < text.indexOf("short00002") && text.indexOf("short00002") < text.indexOf("vid000005e"), "newest first");
  assert(text.includes("This is the spoken text of short00002") && text.includes("longer than the Free plan allows"), "transcripts and skip reasons are in the answer");
  r = await call("get_batch_transcripts", { batch_id: id, start: 2, max_chars: 2000 });
  assert(!r.isError && !r.text.includes("## 1. ") && r.text.includes("## 3. "), "get_batch_transcripts pages with start");
  r = await call("transcribe_videos", { urls: ["https://www.youtube.com/watch?v=vid000001a", "https://youtu.be/vid000001a", "https://www.youtube.com/watch?v=linkonly07"], wait_seconds: 0 });
  assert(!r.isError && r.text.includes("Your links: 2 videos."), "transcribe_videos removes duplicate links");
  const lid = r.data.batch_id;
  text = r.text;
  data = r.data;
  for (let i = 0; i < 20 && !["done", "failed"].includes(data.status); i++) {
    await new Promise((res) => setTimeout(res, 2000));
    const progress = await call("get_batch_transcripts", { batch_id: lid });
    text = progress.text;
    data = progress.data;
  }
  assert(text.includes("2 done") && text.includes("spoken text of linkonly07"), "a link batch finishes; the first link is a cache hit");
  r = await call("get_batch_transcripts", { batch_id: "00000000-0000-4000-8000-000000000000" });
  assert(r.isError && r.text.includes("NOT_FOUND"), "an unknown batch_id is refused");
  r = await call("account_status", {});
  assert(r.text.includes("5 of 25") && r.data.used === 5, `usage counts each delivered transcript (${r.text.split("\n")[1]})`);
  r = await call("get_transcript", { url: "https://www.youtube.com/watch?v=linkonly07" });
  assert(r.data.ok && r.data.transcript.source === "captions" && r.data.page.text.includes("spoken text"), "single transcript returns structured source and page");
  r = await call("search_transcript", { url: "https://www.youtube.com/watch?v=linkonly07", query: "building" });
  assert(r.data.hits.length === 1 && r.data.hits[0].start === 0, "search returns timestamped structured evidence");
  r = await call("account_status", {});
  assert(r.data.used === 7, "repeated shared-cache transcript and search calls still count; batch polling does not");
}

// 6. Refresh token
const ref = await (await fetch(`${BASE}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tok.refresh_token, client_id: reg.client_id }) })).json();
assert(ref.access_token, "refresh token works");

// 7. Bad token
const bad = await fetch(`${BASE}/mcp`, { method: "POST", headers: { Authorization: "Bearer nope", "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{}" });
assert(bad.status === 401, "bad token gets 401");
await client.close();
console.log("ALL PASSED");
