import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";
import type { User } from "./db";
import type { Plan } from "./plans";
import { PLANS } from "./plans";

export const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const CSS = `
:root{--bg:#fbfaf7;--fg:#1d1d1b;--mute:#6b6a65;--line:#e4e1da;--acc:#2f5d50;--card:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--fg:#ecebe6;--mute:#a19f98;--line:#2e2d2a;--acc:#8cc4b2;--card:#1e1e1c}}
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

export function page(title: string, body: string, status = 200, headers?: HeadersInit): Response {
  const h = new Headers(headers);
  h.set("Content-Type", "text/html; charset=utf-8");
  h.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; form-action 'self' https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "no-referrer");
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body><main>${body}</main></body></html>`,
    { status, headers: h },
  );
}

const nav = (signedIn: boolean) =>
  `<header><b><a href="/" style="color:inherit;text-decoration:none">Clerk</a></b><span>${signedIn ? `<a href="/account">Account</a>` : `<a href="/login">Sign in</a>`}</span></header>`;

export function landing(base: string, signedIn: boolean): Response {
  return page(
    "Clerk — transcripts for any reel or video, in your AI chat",
    `${nav(signedIn)}
<h1>Share a reel. Get the transcript in your AI chat.</h1>
<p class="mute">Clerk is a connector for Claude and other AI assistants. Paste a link to an Instagram reel, YouTube video, TikTok, X post or podcast, and your assistant reads what was said.</p>
<div class="card"><b>Connector URL</b><p><span class="url">${esc(base)}/mcp</span></p></div>
<h2>Add it to Claude</h2>
<ol>
<li>Open <b>claude.ai → Settings → Connectors</b>, then <b>Add custom connector</b>.</li>
<li>Name it <b>Clerk</b> and paste the URL above. Select <b>Add</b>.</li>
<li>Select <b>Connect</b> and sign in with Google.</li>
<li>In any chat, paste a link: <i>“Summarize this reel: https://instagram.com/reel/…”</i>. On the phone app, share a reel to Claude.</li>
</ol>
<h2>Claude Code, Codex and others</h2>
<p><code>claude mcp add --transport http clerk ${esc(base)}/mcp</code></p>
<p>Codex: <code>codex mcp add clerk --url ${esc(base)}/mcp</code>, then <code>codex mcp login clerk</code>.</p>
<h2>Plans</h2>
<div class="row">
${Object.values(PLANS)
  .map((p) => `<div class="card" style="flex:1;min-width:220px"><b>${esc(p.name)}</b> · ${esc(p.priceLabel)}<p class="mute">${p.monthlyTranscripts} transcripts a month<br>videos up to ${Math.round(p.maxDurationSec / 60)} min</p></div>`)
  .join("")}
</div>
<p class="mute">Public posts only. Transcripts are cached and shared between users, so a popular reel is instant. <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/status">Status</a></p>`,
  );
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
