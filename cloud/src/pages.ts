import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";
import type { User } from "./db";
import type { Plan } from "./plans";
import { PLANS } from "./plans";
import { KID_SVG } from "./art";

export const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const CSS = `
:root{--bg:#faf7f2;--fg:#16141f;--mute:#6b6878;--line:#e6e1d8;--acc:#3355ff;--card:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--fg:#ecebe6;--mute:#a19f98;--line:#2e2d2a;--acc:#8fa2ff;--card:#1e1e1c}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:720px;margin:0 auto;padding:48px 20px 80px}h1{font-size:2rem;line-height:1.2;margin:0 0 .4em;letter-spacing:-.01em}
h2{font-size:1.15rem;margin:2.2em 0 .6em}p,li{color:var(--fg)}.mute{color:var(--mute)}a{color:var(--acc)}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px 22px;margin:16px 0}
code,.url{font:14px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--line);padding:2px 6px;border-radius:6px;word-break:break-all}
.btn{display:inline-block;background:var(--acc);color:var(--bg);border:0;border-radius:8px;padding:10px 18px;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}
.btn.ghost{background:transparent;color:var(--fg);border:1px solid var(--line)}ol{padding-left:1.2em}li{margin:.3em 0}
.row{display:flex;gap:12px;flex-wrap:wrap;align-items:center}.bar{height:8px;background:var(--line);border-radius:99px;overflow:hidden}.bar>i{display:block;height:100%;background:var(--acc)}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid var(--line);padding:6px 4px;text-align:left;font-size:14px}
header{display:flex;justify-content:space-between;align-items:center;margin-bottom:40px}header b{font-size:1.1rem}`;

export function page(title: string, body: string, status = 200, headers?: HeadersInit, extraCss = ""): Response {
  const h = new Headers(headers);
  h.set("Content-Type", "text/html; charset=utf-8");
  h.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; form-action 'self' https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "no-referrer");
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}${extraCss}</style></head><body><main>${body}</main></body></html>`,
    { status, headers: h },
  );
}

const nav = (signedIn: boolean) =>
  `<header><b><a href="/" style="color:inherit;text-decoration:none">Clerk</a></b><span>${signedIn ? `<a href="/account">Account</a>` : `<a href="/login">Sign in</a>`}</span></header>`;

/** The copy button's script. Its SHA-256 is allowed in the landing page CSP (no other script runs). */
const COPY_JS = `document.querySelectorAll("[data-copy]").forEach(function(b){b.addEventListener("click",function(){navigator.clipboard.writeText(b.getAttribute("data-copy")).then(function(){var t=b.textContent;b.textContent="Copied";b.classList.add("done");setTimeout(function(){b.textContent=t;b.classList.remove("done")},1600)})})})`;
let copyHash = "";
async function copyJsHash(): Promise<string> {
  if (!copyHash) {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(COPY_JS));
    copyHash = btoa(String.fromCharCode(...new Uint8Array(d)));
  }
  return copyHash;
}

const LANDING_CSS = `
:root{--bg:#faf7f2;--ink:#16141f;--mute:#6b6878;--line:#e6e1d8;--blue:#3355ff;--lime:#d4f74a;--card:#fff}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit}
.page{min-height:100vh;display:flex;flex-direction:column;max-width:1120px;margin:0 auto;padding:0 24px}
nav{display:flex;justify-content:space-between;align-items:center;padding:22px 0}
.logo{display:flex;align-items:center;gap:9px;font-weight:800;font-size:19px;letter-spacing:-.02em;text-decoration:none}
.logo i{width:24px;height:24px;border-radius:8px;background:var(--lime);border:2.5px solid var(--ink);display:inline-grid;place-items:center;font-style:normal;font-size:13px;line-height:1}
nav a.in{font-size:15px;font-weight:600;text-decoration:none;padding:8px 14px;border-radius:10px;border:2px solid var(--ink);background:var(--card)}
nav a.in:hover{background:var(--lime)}
.hero{flex:1;display:grid;grid-template-columns:1fr minmax(300px,460px);gap:48px;align-items:center;padding:24px 0 48px}
h1{font-size:clamp(42px,6vw,72px);line-height:1;letter-spacing:-.045em;font-weight:850;margin:0 0 20px}
mark{background:linear-gradient(transparent 58%,var(--lime) 58%,var(--lime) 92%,transparent 92%);color:inherit;padding:0 .06em}
.sub{font-size:clamp(17px,1.5vw,19px);color:var(--mute);max-width:31em;margin:0 0 28px}.sub b{color:var(--ink);font-weight:650}
.cta{display:flex;align-items:center;gap:8px;max-width:500px;background:var(--card);border:2.5px solid var(--ink);border-radius:14px;padding:6px 6px 6px 14px;box-shadow:4px 4px 0 var(--ink)}
.cta code{flex:1;font:15px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.btn{border:0;cursor:pointer;font:inherit;font-weight:700;font-size:15px;padding:10px 16px;border-radius:9px;background:var(--blue);color:#fff;white-space:nowrap}
.btn:hover{filter:brightness(1.08)}.btn.done{background:var(--ink)}
.steps{margin:18px 0 0;font-size:14.5px;color:var(--mute)}.steps b{color:var(--ink);font-weight:650}
.fine{margin-top:26px;font-size:14px;color:var(--mute);display:flex;flex-wrap:wrap;gap:6px 18px}.fine b{color:var(--ink)}
.alt{margin-top:10px;font-size:13px;color:var(--mute)}.alt code{font:12.5px ui-monospace,Menlo,monospace;color:var(--ink);background:#efeae1;padding:2px 6px;border-radius:6px}
.art{display:grid;place-items:center}.kid{width:100%;max-width:460px;height:auto}
@media (prefers-reduced-motion:no-preference){.kid{animation:bob 5s ease-in-out infinite}@keyframes bob{50%{transform:translateY(-6px)}}}
footer{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:18px 0 26px;border-top:1px solid var(--line);font-size:13px;color:var(--mute)}
footer a{text-decoration:none;margin-left:16px}footer a:hover{color:var(--ink)}
@media (max-width:860px){.hero{grid-template-columns:1fr;gap:8px;padding-top:0}.art{order:-1}.kid{max-width:300px}}
`;

export async function landing(base: string, signedIn: boolean): Promise<Response> {
  const mcp = `${base}/mcp`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Clerk: paste a reel, your AI reads it</title>
<meta name="description" content="Paste any reel, Short, TikTok or YouTube link into Claude. Clerk puts the transcript in the chat.">
<meta property="og:title" content="Clerk: paste a reel, your AI reads it"><meta property="og:description" content="Transcripts of any reel, Short, TikTok or YouTube video, right inside Claude.">
<meta property="og:url" content="${esc(base)}"><meta name="theme-color" content="#faf7f2">
<style>${LANDING_CSS}</style></head><body><div class="page">
<nav><a class="logo" href="/"><i>c</i>clerk</a><a class="in" href="${signedIn ? "/account" : "/login"}">${signedIn ? "Account" : "Sign in"}</a></nav>
<main class="hero">
<div>
<h1>Paste a reel.<br>Your AI <mark>reads it.</mark></h1>
<p class="sub">Clerk is a connector for Claude. Share any <b>Instagram reel, YouTube video, TikTok or podcast</b> link, and the transcript lands in your chat in seconds.</p>
<div class="cta"><code>${esc(mcp)}</code><button class="btn" data-copy="${esc(mcp)}">Copy</button></div>
<p class="steps">In Claude: <b>Settings → Connectors → Add custom connector</b>, paste the URL, then <b>Connect</b> with Google.</p>
<p class="alt">Claude Code: <code>claude mcp add --transport http clerk ${esc(mcp)}</code></p>
<p class="fine"><span><b>Free:</b> ${PLANS.free.monthlyTranscripts} transcripts a month</span><span><b>Pro:</b> coming soon</span><span>Public posts only</span></p>
</div>
<div class="art">${KID_SVG}</div>
</main>
<footer><span>Works with Instagram, YouTube, TikTok, X, LinkedIn, Facebook, podcasts and 20+ more.</span><span><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/status">Status</a></span></footer>
</div><script>${COPY_JS}</script></body></html>`;
  const h = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; script-src 'sha256-${await copyJsHash()}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cache-Control": "public, max-age=300",
  });
  return new Response(html, { headers: h });
}

export function consentPage(d: ConsentDescription, handle: string): Response {
  const name = esc(d.clientName);
  const origin = d.clientDomain ? `Published by <b>${esc(d.clientDomain)}</b>.` : "This app registered itself. Its name is not verified.";
  return page(
    `Connect ${d.clientName} to Clerk`,
    `${nav(false)}<h1>Connect ${name} to Clerk?</h1>
<p>${origin} After you sign in, access goes to <b>${esc(d.redirectHost)}</b>.</p>
${d.redirectIsLoopback ? "<p><b>This sends access to an app on your computer.</b> Continue only if you just started connecting from it.</p>" : ""}
<p class="mute">${name} will be able to get video transcripts with your Clerk account and read your plan and usage.</p>
<form method="post" action="/authorize"><input type="hidden" name="handle" value="${esc(handle)}">
<div class="row"><button class="btn" name="decision" value="approve">Continue with Google</button><button class="btn ghost" name="decision" value="deny">Cancel</button></div></form>`,
  );
}

export function accountPage(base: string, user: User, plan: Plan, used: number, opts: { billingReady: boolean; flash?: string }): Response {
  const pct = Math.min(100, Math.round((used / plan.monthlyTranscripts) * 100));
  const upgrade =
    plan.id === "free"
      ? opts.billingReady
        ? `<form method="post" action="/billing/checkout"><button class="btn">Upgrade to Pro · ${esc(PLANS.pro.priceLabel)}</button></form>`
        : `<p class="mute">Pro plan coming soon.</p>`
      : `<p>Pro plan${user.plan_until ? ` until ${new Date(user.plan_until * 1000).toISOString().slice(0, 10)}` : ""}.</p>`;
  return page(
    "Your Clerk account",
    `${nav(true)}<h1>Your account</h1>${opts.flash ? `<div class="card">${esc(opts.flash)}</div>` : ""}
<div class="card"><div class="row" style="justify-content:space-between"><span>${esc(user.email)}</span><b>${esc(plan.name)}</b></div>
<p>${used} of ${plan.monthlyTranscripts} transcripts used this month</p><div class="bar"><i style="width:${pct}%"></i></div>
<p class="mute">Videos up to ${Math.round(plan.maxDurationSec / 60)} min. The count resets on the 1st (UTC).</p></div>
${upgrade}
<h2>Connect</h2><p>Connector URL: <span class="url">${esc(base)}/mcp</span>. See <a href="/">setup steps</a>.</p>
<form method="post" action="/logout"><button class="btn ghost">Sign out</button></form>`,
  );
}

export function message(title: string, text: string, status = 400): Response {
  return page(title, `${nav(false)}<h1>${esc(title)}</h1><p>${esc(text)}</p><p><a href="/">Back to Clerk</a></p>`, status);
}

export function legal(kind: "privacy" | "terms"): Response {
  const body =
    kind === "privacy"
      ? `<h1>Privacy</h1><p>We store your Google account id, email, name and picture to run your account, and a log of the links you send (for limits, debugging and abuse prevention) for 30 days.</p>
<p>Transcripts of public videos are cached and may be served to other users who send the same link. We do not sell data. Payments are handled by our payment provider. To delete your account, email us from your Google address.</p>`
      : `<h1>Terms</h1><p>Use Clerk only for content you have the right to access and process. You are responsible for how you use transcripts. The service is provided as is, without warranty. We may limit or end access for abuse.</p>`;
  return page(kind === "privacy" ? "Privacy" : "Terms", `${nav(false)}${body}`);
}
