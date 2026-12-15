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
const tools = (await client.listTools()).tools.map((t) => t.name);
assert(tools.includes("get_transcript") && tools.includes("search_transcript") && tools.includes("account_status"), `tools listed: ${tools.join(", ")}`);

const call = async (name, args) => {
  const t0 = Date.now();
  const r = await client.callTool({ name, arguments: args });
  return { ms: Date.now() - t0, isError: !!r.isError, text: r.content.map((c) => c.text).join("\n") };
};

let r = await call("account_status", {});
assert(!r.isError && r.text.includes(`${WHO}@example.com`) && /free/i.test(r.text) && r.text.includes("new videos"), "account_status shows the Google account and the free daily limit");

r = await call("get_transcript", { url: "https://example.com/video.mp4" });
assert(r.isError && r.text.includes("UNSUPPORTED"), "unsupported site is refused");

r = await call("get_transcript", { url: "http://localhost/x" });
assert(r.isError && r.text.includes("BAD_URL"), "private address is refused");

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

// 6. Refresh token
const ref = await (await fetch(`${BASE}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tok.refresh_token, client_id: reg.client_id }) })).json();
assert(ref.access_token, "refresh token works");

// 7. Bad token
const bad = await fetch(`${BASE}/mcp`, { method: "POST", headers: { Authorization: "Bearer nope", "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{}" });
assert(bad.status === 401, "bad token gets 401");
await client.close();
console.log("ALL PASSED");
