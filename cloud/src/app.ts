/**
 * Clerk app: share a video link from any app, get the transcript on the clipboard.
 *
 * - /app            the installable web app (also works as a paste box on any device)
 * - /app/share      the Web Share Target: Android's share sheet opens this with ?title=&text=&url=
 * - /app/manifest.webmanifest, /app/sw.js, /app/icon-*.png
 * - /app/ios        how to set up the iPhone Shortcut (iOS has no web share target)
 *
 * The page calls POST /api/transcript with the website session and the X-Clerk-App header.
 * A web page may write the clipboard only while it has focus: when the transcript arrives
 * while the app is in the background, the app shows a notification and copies as soon as
 * it is in front again (or on the Copy button).
 */
import icon192 from "../assets/icon-192.png";
import icon512 from "../assets/icon-512.png";
import icon512m from "../assets/icon-512-maskable.png";
import type { Env } from "./env";
import { esc } from "./pages";
import { sessionUserId } from "./session";

const PAPER = "#F3EEE4";

const MANIFEST = {
  name: "Clerk: video to text",
  short_name: "Clerk",
  description: "Share a reel or video link to Clerk. The transcript lands on your clipboard.",
  id: "/app",
  start_url: "/app",
  scope: "/app",
  display: "standalone",
  background_color: PAPER,
  theme_color: PAPER,
  icons: [
    { src: "/app/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/app/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "/app/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
  share_target: {
    action: "/app/share",
    method: "GET",
    enctype: "application/x-www-form-urlencoded",
    params: { title: "title", text: "text", url: "url" },
  },
};

const SW = `// Clerk app service worker: makes the app installable and handles notification taps.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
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
:root{--paper:${PAPER};--ink:#141414;--mute:#5c5850;--white:#fffdf8;--hot:#FF4A1C;--mark:#FFE14A;--ok:#1a9e5a}
a{color:var(--ink)}
*{box-sizing:border-box}html,body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:640px;margin:0 auto;padding:18px 16px 48px}
header{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}
.logo{display:flex;gap:8px;align-items:center;font-weight:800;font-size:20px;letter-spacing:-.03em;text-decoration:none;color:inherit}
.logo svg{width:26px;height:26px}
h1{font-size:clamp(24px,6vw,32px);line-height:1.1;letter-spacing:-.03em;margin:4px 0 8px}
p{margin:.4em 0}.mute{color:var(--mute)}.small{font-size:13px}
.card{background:var(--white);border:2.5px solid var(--ink);border-radius:14px;padding:14px;box-shadow:4px 4px 0 var(--ink);margin:14px 0}
form.go{display:flex;gap:8px}input[type=text]{flex:1;min-width:0;font:inherit;padding:12px;border:2.5px solid var(--ink);border-radius:12px;background:var(--white)}
.btn{display:inline-block;border:0;cursor:pointer;font:inherit;font-weight:700;padding:12px 16px;border-radius:12px;background:var(--ink);color:var(--white);box-shadow:3px 3px 0 var(--hot);text-decoration:none;white-space:nowrap}
.btn.ghost{background:var(--white);color:var(--ink);border:2.5px solid var(--ink);box-shadow:none;padding:9px 14px}
.btn.done{background:var(--ok);box-shadow:3px 3px 0 var(--ink)}
.status{font-weight:600;min-height:1.5em}.status.err{color:#b3261e}.status.ok{color:var(--ok)}
.spin{display:inline-block;width:14px;height:14px;border:2.5px solid var(--ink);border-right-color:transparent;border-radius:50%;animation:s 1s linear infinite;vertical-align:-2px;margin-right:6px}
@keyframes s{to{transform:rotate(360deg)}}
.result h2{font-size:17px;margin:0 0 4px}.text{max-height:38vh;overflow:auto;white-space:pre-wrap;font-size:14.5px;border-top:1.5px dashed #c9c2b4;margin-top:10px;padding-top:10px}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
ul.hist{list-style:none;padding:0;margin:0}ul.hist li{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1.5px dashed #c9c2b4}
ul.hist span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px}
ol.steps{padding-left:1.3em}ol.steps li{margin:.5em 0}code{font:13.5px ui-monospace,Menlo,monospace;background:#eae3d5;padding:1px 6px;border-radius:5px;word-break:break-all}
@media (prefers-reduced-motion:reduce){.spin{animation:none}}
`;

const LOGO = `<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="2" y="3" width="24" height="20" rx="6" fill="#FFE14A" stroke="#141414" stroke-width="2.5"/><path d="M8 26l3-3.5" stroke="#141414" stroke-width="2.5" stroke-linecap="round"/><path d="M8 10h12M8 15h8" stroke="#141414" stroke-width="2.5" stroke-linecap="round"/><circle cx="26" cy="23" r="4.5" fill="#FF4A1C" stroke="#141414" stroke-width="2.5"/></svg>`;

const JS = `(function(){
"use strict";
var $=function(id){return document.getElementById(id)};
var statusEl=$("status"),result=$("result"),histEl=$("hist"),form=$("go"),input=$("link"),copyBtn=$("copy"),notifBtn=$("notif");
var pending=null,last=null,KEY="clerk.history";
function status(msg,cls,busy){statusEl.className="status "+(cls||"");statusEl.textContent="";if(busy){var s=document.createElement("span");s.className="spin";statusEl.appendChild(s)}statusEl.appendChild(document.createTextNode(msg))}
function hist(){try{return JSON.parse(localStorage.getItem(KEY)||"[]")}catch(e){return[]}}
function save(item){var h=hist().filter(function(x){return x.url!==item.url});h.unshift(item);localStorage.setItem(KEY,JSON.stringify(h.slice(0,20)));renderHist()}
function renderHist(){var h=hist();histEl.textContent="";$("histbox").hidden=!h.length;h.forEach(function(x){var li=document.createElement("li");var s=document.createElement("span");s.textContent=x.title||x.url;var b=document.createElement("button");b.className="btn ghost";b.textContent="Copy";b.onclick=function(){copy(x.text,b)};li.appendChild(s);li.appendChild(b);histEl.appendChild(li)})}
function show(j){last=j;result.hidden=false;$("rt").textContent=j.title||"(untitled)";$("rm").textContent=[j.uploader,j.platform,j.cached?"cached":""].filter(Boolean).join(" · ");$("rx").textContent=j.text||"(No speech found in this video.)"}
function copy(text,btn){if(!navigator.clipboard)return Promise.resolve(false);return navigator.clipboard.writeText(text).then(function(){if(btn){var t=btn.textContent;btn.textContent="Copied";btn.classList.add("done");setTimeout(function(){btn.textContent=t;btn.classList.remove("done")},1600)}return true},function(){return false})}
function notify(title,body){if(!("Notification" in window)||Notification.permission!=="granted"||!navigator.serviceWorker)return;navigator.serviceWorker.ready.then(function(r){r.showNotification(title,{body:body,tag:"clerk",icon:"/app/icon-192.png",badge:"/app/icon-192.png"})})}
function copyPending(){if(!pending)return;var t=pending;copy(t,copyBtn).then(function(ok){if(ok){pending=null;status("Copied to your clipboard. Paste it anywhere.","ok")}})}
function run(shared){
  status("Getting the transcript…","",true);result.hidden=true;
  fetch("/api/transcript",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","X-Clerk-App":"1"},body:JSON.stringify({text:shared})})
  .then(function(r){return r.json().catch(function(){return{ok:false,code:"INTERNAL",message:"Unexpected answer from Clerk. Try again."}})})
  .then(function(j){
    if(!j.ok){status(j.message||"Something went wrong.","err");if(j.code==="NOT_SIGNED_IN")$("signin").hidden=false;if(document.hidden)notify("Clerk could not get this video",j.message||"");return}
    if(!j.text||!j.text.trim()){show(j);status("No words found in this video. If it is music, the singing may be too mixed in to hear. This did not use your monthly limit.","err");return}
    save({url:j.url,title:j.title,text:j.text,at:Date.now()});show(j);pending=j.text;
    if(document.hidden){notify("Transcript ready","Tap to copy: "+(j.title||j.url));return}
    copy(j.text,copyBtn).then(function(ok){if(ok){pending=null;status("Copied to your clipboard. Paste it anywhere.","ok")}else status("Ready. Tap Copy.","")});
  },function(){status("No connection to Clerk. Check your internet and try again.","err")});
}
form.addEventListener("submit",function(e){e.preventDefault();var v=input.value.trim();if(v)run(v)});
copyBtn.addEventListener("click",function(){if(last)copy(last.text,copyBtn).then(function(ok){if(ok){pending=null;status("Copied to your clipboard. Paste it anywhere.","ok")}})});
document.addEventListener("visibilitychange",function(){if(!document.hidden)copyPending()});
window.addEventListener("focus",copyPending);
if(navigator.serviceWorker){navigator.serviceWorker.register("/app/sw.js",{scope:"/app"}).catch(function(){});navigator.serviceWorker.addEventListener("message",function(e){if(e.data&&e.data.t==="copy")copyPending()})}
if("Notification" in window&&Notification.permission==="default"){notifBtn.hidden=false;notifBtn.onclick=function(){Notification.requestPermission().then(function(p){notifBtn.hidden=p!=="default"})}}
renderHist();
var q=new URLSearchParams(location.search);
if(q.get("copy")==="last"){var h=hist();if(h[0]){show({title:h[0].title,url:h[0].url,text:h[0].text});pending=h[0].text;copyPending()}}
var shared=[q.get("url"),q.get("text"),q.get("title")].filter(Boolean).join(" ");
if(location.pathname==="/app/share"||shared){history.replaceState(null,"","/app");if(shared)run(shared);else status("Nothing was shared. Paste a link below.","err")}
})();`;

let csp = "";
async function pageCsp(): Promise<string> {
  if (!csp) {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JS));
    const h = btoa(String.fromCharCode(...new Uint8Array(d)));
    csp =
      // static.cloudflareinsights.com: Cloudflare Web Analytics, which the zone injects.
      `default-src 'none'; script-src 'sha256-${h}' https://static.cloudflareinsights.com; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://cloudflareinsights.com; ` +
      "manifest-src 'self'; worker-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
  }
  return csp;
}

function shell(title: string, body: string, script = ""): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title><meta name="theme-color" content="${PAPER}"><link rel="manifest" href="/app/manifest.webmanifest">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/app/icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="robots" content="noindex">
<style>${CSS}</style></head><body><main>
<header><a class="logo" href="/">${LOGO}clerk</a><a class="small" href="/account">Account</a></header>
${body}</main>${script ? `<script>${script}</script>` : ""}</body></html>`;
}

async function appPage(signedIn: boolean): Promise<Response> {
  const body = `<h1>Video in. Text out.</h1>
<p class="mute">Share a reel or video to <b>Clerk</b> from Instagram, YouTube, X or any app. The transcript lands on your clipboard.</p>
<div class="card" id="signin"${signedIn ? " hidden" : ""}><p><b>Sign in once</b> so Clerk knows your account.</p><p><a class="btn" href="/login?next=app">Sign in with Google</a></p></div>
<div class="status" id="status" role="status" aria-live="polite"></div>
<form class="go" id="go"><input type="text" id="link" inputmode="url" placeholder="…or paste a link here" aria-label="Video link"><button class="btn">Get text</button></form>
<div class="card result" id="result" hidden><h2 id="rt"></h2><p class="mute small" id="rm"></p><div class="row"><button class="btn" id="copy" type="button">Copy</button></div><div class="text" id="rx"></div></div>
<p><button class="btn ghost" id="notif" type="button" hidden>Turn on notifications</button></p>
<div id="histbox" hidden><h2 style="font-size:16px;margin:22px 0 6px">Recent</h2><ul class="hist" id="hist"></ul></div>
<div class="card small"><b>Add Clerk to your share sheet</b>
<p><b>Android (Chrome):</b> open this page, tap ⋮ → <b>Install app</b> (or <b>Add to Home screen</b>). Clerk then shows up when you tap <b>Share</b> on a reel.</p>
<p><b>iPhone:</b> iOS does not let web apps into the share sheet. Use the <a href="/app/ios">Clerk Shortcut</a> instead: share → Clerk → copied.</p>
<p class="mute">Each transcript counts toward your monthly limit (25 on Free). Videos someone already asked for come back instantly.</p></div>`;
  return new Response(shell("Clerk", body, JS), {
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
<p class="mute">iOS keeps web apps out of the share sheet, so Clerk uses a Shortcut. You set it up once (about 2 minutes). Then: tap <b>Share</b> on a reel → <b>Clerk</b> → the transcript is on your clipboard and a notification says so.</p>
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
<li>Add the action <b>Copy to Clipboard</b> (it copies the result of the step before).</li>
<li>Add the action <b>Show Notification</b> with the text <code>Clerk: transcript copied</code>.</li>
</ol></div>
<div class="card"><b>3. Use it</b><p>In Instagram, YouTube or X: <b>Share</b> → <b>Clerk</b> (scroll the app row or tap <b>More</b> the first time). A new reel takes about 15 seconds. If something goes wrong, the clipboard holds a line that starts with <i>Clerk could not get this video</i> and says why.</p></div>
<p class="small mute">Your key acts as your account: anyone who has it can use your monthly transcripts. You can delete it in your account at any time.</p>`;
  return new Response(shell("Clerk on iPhone", body), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'", "Cache-Control": "public, max-age=300" },
  });
}

export async function appRoute(req: Request, env: Env, url: URL): Promise<Response | null> {
  const p = url.pathname;
  if (!p.startsWith("/app") || (p.length > 4 && p[4] !== "/")) return null;
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const png = (data: ArrayBuffer) => new Response(data, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=604800" } });
  switch (p) {
    case "/app":
    case "/app/":
    case "/app/share":
      return appPage(!!(await sessionUserId(env, req)));
    case "/app/ios":
      return iosPage((env.PUBLIC_URL || url.origin).replace(/\/$/, ""));
    case "/app/manifest.webmanifest":
      return new Response(JSON.stringify(MANIFEST), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" } });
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
