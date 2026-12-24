/**
 * Clerk app: share a video link from any app, get the transcript on the clipboard.
 *
 * - /app            the installable web app (also works as a paste box on any device)
 * - /app/share      accepts Android shares by POST and legacy GET installs
 * - /app/manifest.webmanifest, /app/sw.js, /app/icon-*.png
 * - /app/ios        how to set up the iPhone Shortcut (iOS has no web share target)
 * - /developers     agent and HTTP setup guides, separate from the mobile app
 *
 * The page calls POST /api/transcript with the website session and the X-Clerk-App header.
 * A web page may write the clipboard only while it has focus: when the transcript arrives
 * while the app is in the background, the app shows a notification and copies as soon as
 * it is in front again (or on the Copy button).
 */
import icon192 from "../assets/icon-192.png";
import icon512 from "../assets/icon-512.png";
import icon512m from "../assets/icon-512-maskable.png";
import { extractUrl } from "./api";
import { receiveShare, SHARE_TYPES } from "./share";
import { JS } from "./app-client";
import { INSTALL_HELP, INSTALL_ICON, SETUP_CSS, STORY } from "./app-setup";
import { COPY_SCRIPT, DEV_CSS, developerGuide } from "./developers";
import type { Env } from "./env";
import { esc } from "./pages";
import { sessionUserId } from "./session";

const PAPER = "#F3EEE4";

const MANIFEST = {
  name: "Clerk transcripts",
  short_name: "Clerk",
  description: "Share a reel or video link to Clerk. The transcript lands on your clipboard.",
  id: "/app",
  start_url: "/app",
  scope: "/app",
  display: "standalone",
  related_applications: [{ platform: "webapp", url: "/app/manifest.webmanifest" }],
  background_color: PAPER,
  theme_color: PAPER,
  icons: [
    { src: "/app/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/app/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "/app/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
  share_target: {
    action: "/app/share",
    // Explicitly retain text/plain when asking Android for other link formats.
    method: "POST",
    enctype: "multipart/form-data",
    params: {
      title: "title", text: "text", url: "url",
      files: [{ name: "link", accept: SHARE_TYPES }],
    },
  },
};

const SW = `// Keep account pages and shared links out of the cache.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || e.request.mode !== "navigate" || !["/app", "/app/", "/app/share"].includes(new URL(e.request.url).pathname)) return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Clerk is offline</title>' +
    '<h1>Clerk is offline</h1><p>Reconnect and reload this page to try again.</p>',
    {status: 503, headers: {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"}}
  )));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).pathname.startsWith("/app")) {
        await c.focus();
        c.postMessage({ t: "copy" });
        return;
      }
    }
    await self.clients.openWindow("/app?copy=last");
  })());
});
`;

const CSS = `
:root{--paper:${PAPER};--ink:#141414;--mute:#5c5850;--white:#fffdf8;--hot:#FF4A1C;--mark:#FFE14A;--ok:#137343}
[hidden]{display:none!important}
a{color:var(--ink)}
*{box-sizing:border-box}html,body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:640px;margin:0 auto;padding:18px 16px 48px}
header{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}
.logo{display:flex;gap:8px;align-items:center;font-weight:800;font-size:20px;letter-spacing:-.03em;text-decoration:none;color:inherit}
.logo svg{width:26px;height:26px}
h1{font-size:clamp(24px,6vw,32px);line-height:1.1;letter-spacing:-.03em;margin:4px 0 8px}
p{margin:.4em 0}.mute{color:var(--mute)}.small{font-size:13px}
.card{background:var(--white);border:2.5px solid var(--ink);border-radius:14px;padding:14px;box-shadow:4px 4px 0 var(--ink);margin:14px 0}
form.go{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0 8px}
input[type=text]{flex:1;min-width:0;font:inherit;padding:12px;border:2.5px solid var(--ink);border-radius:12px;background:var(--white)}
form.go:has(input:placeholder-shown) #submit,form.go:has(input:not(:placeholder-shown)) #paste{display:none}
button:disabled{cursor:wait;opacity:.65}
summary{cursor:pointer;font-weight:700;padding:10px 0}
details p{margin:0 0 10px}
.result,.status{overflow-wrap:anywhere}
.status:empty{display:none}
.btn{display:inline-block;border:0;cursor:pointer;font:inherit;font-weight:700;padding:12px 16px;border-radius:12px;background:var(--ink);color:var(--white);box-shadow:3px 3px 0 var(--hot);text-decoration:none;white-space:nowrap}
.btn.ghost{background:var(--white);color:var(--ink);border:2.5px solid var(--ink);box-shadow:none;padding:9px 14px}
.btn.done{background:var(--ok);box-shadow:3px 3px 0 var(--ink)}
.status{font-weight:600;min-height:1.5em;margin:12px 0}.status.err{color:#b3261e}.status.ok{color:var(--ok)}
.spin{display:inline-block;width:14px;height:14px;border:2.5px solid var(--ink);border-right-color:transparent;border-radius:50%;animation:s 1s linear infinite;vertical-align:-2px;margin-right:6px}
@keyframes s{to{transform:rotate(360deg)}}
.result h2{font-size:17px;margin:0 0 4px}.text{max-height:38vh;overflow:auto;white-space:pre-wrap;font-size:14.5px;border-top:1.5px dashed #c9c2b4;margin-top:10px;padding-top:10px}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
ul.hist{list-style:none;padding:0;margin:0}ul.hist li{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1.5px dashed #c9c2b4}
ul.hist span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px}
.workspace-field{display:block;font-size:14px;font-weight:700;margin:14px 0 6px}
.workspace-input{width:100%;min-width:0;font:inherit;padding:10px;border:2px solid var(--ink);border-radius:10px;background:var(--white);color:var(--ink)}
.export-row{margin-top:14px}.export-row select{flex:1;min-width:110px;width:auto}
.passages{padding:0;list-style:none;max-height:38vh;overflow:auto;font-size:14.5px}
.passages li{padding:12px 0;border-bottom:1.5px dashed #c9c2b4}.passages p{white-space:pre-wrap;overflow-wrap:anywhere}
.passage-time{font-variant-numeric:tabular-nums;font-weight:700}mark{background:var(--mark);color:var(--ink)}
.hist .history-actions{flex-shrink:0}.hist .btn{font-size:13px;min-height:44px;padding:8px 10px}
ul.hist li{flex-wrap:wrap}ul.hist li>span{flex:1 1 100%;white-space:normal;overflow-wrap:anywhere}
#historyState:empty{display:none}#historyState{margin-top:12px}#searchState{margin-top:8px}
ol.steps{padding-left:1.3em}ol.steps li{margin:.5em 0}code{font:13.5px ui-monospace,Menlo,monospace;background:#eae3d5;padding:1px 6px;border-radius:5px;word-break:break-all}
@media (prefers-reduced-motion:reduce){.spin{animation:none}}
`;

const LOGO = `<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="2" y="3" width="24" height="20" rx="6" fill="#FFE14A" stroke="#141414" stroke-width="2.5"/><path d="M8 26l3-3.5" stroke="#141414" stroke-width="2.5" stroke-linecap="round"/><path d="M8 10h12M8 15h8" stroke="#141414" stroke-width="2.5" stroke-linecap="round"/><circle cx="26" cy="23" r="4.5" fill="#FF4A1C" stroke="#141414" stroke-width="2.5"/></svg>`;

const policies = new Map<string, string>();
async function pageCsp(script = JS): Promise<string> {
  let csp = policies.get(script);
  if (!csp) {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(script));
    const h = btoa(String.fromCharCode(...new Uint8Array(d)));
    csp =
      // static.cloudflareinsights.com: Cloudflare Web Analytics, which the zone injects.
      `default-src 'none'; script-src 'sha256-${h}' https://static.cloudflareinsights.com; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://cloudflareinsights.com; ` +
      "manifest-src 'self'; worker-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
    policies.set(script, csp);
  }
  return csp;
}

function shell(title: string, body: string, page: "app" | "ios" | "developer"): string {
  const developer = page === "developer";
  const script = developer ? COPY_SCRIPT : page === "app" ? JS : "";
  const styles = developer ? DEV_CSS : page === "app" ? SETUP_CSS : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title><meta name="theme-color" content="${PAPER}">${developer ? "" : '<link rel="manifest" href="/app/manifest.webmanifest">'}
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/app/icon-192.png">
<meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="robots" content="noindex">
<style>${CSS}${styles}</style></head><body><main>
<header><a class="logo" href="/">${LOGO}clerk</a><a class="small" href="/account">Account</a></header>
${body}</main>${script ? `<script>${script}</script>` : ""}</body></html>`;
}

async function appPage(signedIn: boolean, url: URL, external: boolean): Promise<Response> {
  const q = url.searchParams;
  const link = extractUrl(q.get("url")) ?? extractUrl(q.get("text")) ?? extractUrl(q.get("title"));
  const body = `<section class="phone">
<h1>Video <span>transcripts</span></h1>
<div id="guide">
<p class="intro" id="intro">Share a link to copy the transcript.</p>
${STORY}
<button class="btn action" type="button" id="install" hidden>${INSTALL_ICON}<span>Add to Home Screen</span></button>
</div>
<div id="installState" role="status"></div>
<div id="signin"${signedIn ? " hidden" : ""}><a class="btn action" id="login" href="/login?next=app">Sign in with Google</a></div>
<form class="go" id="go"${signedIn ? "" : " hidden"}${external ? " data-review" : ""}>
<input type="text" id="link" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste a video link" aria-label="Video link" value="${esc(link ?? "")}" required>
<button class="btn" id="submit">Get transcript</button><button class="btn ghost" id="paste" type="button" hidden>Paste</button></form>
<div class="status" id="status" role="status" aria-live="polite"></div>
<div class="card result" id="result" hidden>
<h2 id="rt" tabindex="-1"></h2><p class="mute small" id="rm"></p>
<div class="row"><button class="btn" id="copy" type="button">Copy</button><a id="sourceLink" class="btn ghost" target="_blank" rel="noopener noreferrer" hidden>Open video</a></div>
<label class="workspace-field" for="transcriptSearch">Find in transcript</label>
<input class="workspace-input" type="search" id="transcriptSearch" placeholder="Find a word or phrase" autocomplete="off" maxlength="200">
<p class="mute small" id="searchState" role="status"></p>
<div class="text" id="rx"></div><ol class="passages" id="passages" hidden></ol>
<label class="workspace-field" for="exportFormat">Download transcript</label>
<div class="row export-row"><select class="workspace-input" id="exportFormat"><option value="txt">Plain text (.txt)</option><option value="md">Markdown (.md)</option><option value="srt">Subtitles (.srt)</option><option value="vtt">WebVTT (.vtt)</option></select><button class="btn ghost" type="button" id="download">Download</button></div>
<p class="mute small" id="timingNote"></p>
</div>
<p class="mute small" id="historyState" role="status"></p>
<p class="mute small quota">25 free transcripts a month</p>
<div class="extras">
<details id="histbox" hidden><summary>Recent transcripts</summary>
<p class="mute small">Your last 20 transcripts, saved on this browser. People who use this browser can see them. Reopening or downloading does not use your monthly allowance.</p>
<label class="workspace-field" for="historySearch">Search recent transcripts</label>
<input class="workspace-input" type="search" id="historySearch" placeholder="Search titles or transcript text" autocomplete="off" maxlength="200">
<p class="mute small" id="historyEmpty" role="status" hidden>No saved transcripts match.</p>
<ul class="hist" id="hist"></ul></details>
<div id="android" hidden>
<details id="help"><summary>Can’t find Clerk in Instagram?</summary>
<p>Tap <b>Share to… → More</b> to see all apps. Look for Clerk in Android’s <b>Settings → Apps</b>. A shortcut alone can’t receive links.</p>
<p id="testHint" hidden>Choose Clerk in the menu. This test is free.</p>
<button class="btn ghost" id="test" type="button" hidden>Test sharing</button>
<p>Or choose <b>Copy link</b> on the Reel and paste it here.</p>
</details></div>
<div id="iphone" hidden><a href="/app/ios">Set up the iPhone Shortcut <span aria-hidden="true">→</span></a></div>
<details id="options"><summary>More options</summary>
<p><button class="btn ghost" id="notif" type="button" hidden>Turn on notifications</button></p>
<p>Prefer to work in chat? Connect <a href="/#connect">Claude</a> or <a href="/developers">Codex</a>.</p></details>
</div></section>${INSTALL_HELP}`;
  return new Response(shell("Clerk", body, "app"), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": await pageCsp(),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function iosPage(base: string): Response {
  const api = `${base}/api/transcript?format=text`;
  const body = `<h1>Clerk on iPhone</h1>
<p class="mute">Set up the Shortcut once. Then tap <b>Share → Clerk</b> on a Reel to copy the transcript.</p>
<div class="card"><b>1. Get your Clerk key</b><p>Open <a href="/account#keys">your account</a>, create an API key, and copy it. It starts with <code>clk_</code>.</p></div>
<div class="card"><b>2. Build the Shortcut</b>
<ol class="steps">
<li>Open the <b>Shortcuts</b> app → <b>+</b>. Name it <b>Clerk</b>.</li>
<li>Tap <b>ⓘ</b> (Details) → turn on <b>Show in Share Sheet</b>. Under share sheet types, keep <b>URLs</b> and <b>Text</b>.</li>
<li>Add the action <b>Get Contents of URL</b>:
  <ul><li>URL: <code>${esc(api)}</code></li>
  <li>Method: <b>POST</b></li>
  <li>Headers: add <code>Authorization</code> with the value <code>Bearer clk_…</code> (your key).</li>
  <li>Request Body: <b>JSON</b>. Add a field <code>url</code>, type Text, value: the <b>Shortcut Input</b> variable.</li></ul></li>
<li>Add <b>Get Text from Input</b> using the result of the request. Add <b>If</b> and check whether this text <b>begins with</b> <code>Clerk could not get this video</code>.</li>
<li>Under <b>If</b>, use <b>Show Notification</b> with that text. Under <b>Otherwise</b>, use <b>Copy to Clipboard</b> with the text from step 4, then <b>Show Notification</b> with <code>Clerk transcript copied</code>.</li>
</ol></div>
<div class="card"><b>3. Use it</b><p>In Instagram, YouTube or X, tap <b>Share</b> → <b>Clerk</b>. Scroll down to the actions list the first time. A new Reel takes about 15 seconds. Clerk reports a failed request in a notification and leaves your clipboard alone.</p></div>
<p class="small mute">Keep your key private. Anyone who has it can use your monthly transcripts. You can delete the key in your account.</p>`;
  return new Response(shell("Clerk on iPhone", body, "ios"), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'", "Cache-Control": "public, max-age=300" },
  });
}

export async function appRoute(req: Request, env: Env, url: URL): Promise<Response | null> {
  const p = url.pathname;
  if ((p === "/developers" || p === "/developers/api") && (req.method === "GET" || req.method === "HEAD")) {
    const api = p.endsWith("/api");
    const guide = developerGuide((env.PUBLIC_URL || url.origin).replace(/\/$/, ""), api);
    return new Response(shell(api ? "Clerk transcript API" : "Clerk for developers", guide, "developer"), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": await pageCsp(COPY_SCRIPT),
        "Cache-Control": "public, max-age=300",
        "Referrer-Policy": "no-referrer",
      },
    });
  }
  if (!p.startsWith("/app") || (p.length > 4 && p[4] !== "/")) return null;
  if (p === "/app/share" && req.method === "POST") return receiveShare(req);
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const png = (data: ArrayBuffer) => new Response(data, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=604800" } });
  switch (p) {
    case "/app":
    case "/app/":
    case "/app/share":
      return appPage(!!(await sessionUserId(env, req)), url, req.headers.get("Sec-Fetch-Site") === "cross-site");
    case "/app/ios":
      return iosPage((env.PUBLIC_URL || url.origin).replace(/\/$/, ""));
    case "/app/manifest.webmanifest":
      return new Response(JSON.stringify(MANIFEST), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-cache" } });
    case "/app/sw.js":
      return new Response(SW, { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache", "Service-Worker-Allowed": "/app" } });
    case "/app/icon-192.png":
      return png(icon192);
    case "/app/icon-512.png":
      return png(icon512);
    case "/app/icon-512-maskable.png":
      return png(icon512m);
  }
  return null;
}
