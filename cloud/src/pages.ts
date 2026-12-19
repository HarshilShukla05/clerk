import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";
import type { User } from "./db";
import type { Plan } from "./plans";
import type { ApiKeyRow } from "./apikeys";
import { MAX_KEYS } from "./apikeys";
import { publicPage } from "./public-design";
import { PLANS } from "./plans";

export const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const CSS = `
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

export function page(title: string, body: string, status = 200, headers?: HeadersInit, extraCss = "", head = ""): Response {
  const h = new Headers(headers);
  h.set("Content-Type", "text/html; charset=utf-8");
  h.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; form-action 'self' https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "no-referrer");
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>${head}<style>${CSS}${extraCss}</style></head><body><main>${body}</main></body></html>`,
    { status, headers: h },
  );
}

const nav = (signedIn: boolean) =>
  `<header><b><a href="/" style="color:inherit;text-decoration:none">Clerk</a></b><span>${signedIn ? `<a href="/account">Account</a>` : `<a href="/login">Sign in</a>`}</span></header>`;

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

export function accountPage(user: User, plan: Plan, used: number, opts: { own?: boolean; billingReady: boolean; flash?: string; keys?: ApiKeyRow[] }): Response {
  const day = (t: number | null) => (t ? new Date(t * 1000).toISOString().slice(0, 10) : "never");
  const keys = opts.keys ?? [];
  const keyRows = keys
    .map(
      (k) => `<tr><td>${esc(k.name)}</td><td><code>${esc(k.prefix)}…</code></td><td class="mute">${day(k.created_at)}</td><td class="mute">${day(k.last_used_at)}</td>
<td><form method="post" action="/account/keys"><input type="hidden" name="op" value="revoke"><input type="hidden" name="id" value="${esc(k.id)}"><button class="btn ghost">Delete</button></form></td></tr>`,
    )
    .join("");
  const keysHtml = `<details class="card"><summary style="font-weight:650;cursor:pointer">API keys</summary>
<p id="keys" class="mute">Use a key for the <a href="/app/ios">iPhone Shortcut</a> or <a href="/developers/api">your own scripts</a>.</p>
<div style="overflow-x:auto">${keys.length ? `<table><tr><th>Name</th><th>Key</th><th>Created</th><th>Last used</th><th></th></tr>${keyRows}</table>` : `<p class="mute">No keys yet.</p>`}
</div>
${keys.length < MAX_KEYS ? `<form method="post" action="/account/keys" class="row" style="margin-top:10px"><input type="hidden" name="op" value="create"><input name="name" aria-label="Key name" maxlength="40" placeholder="Name, e.g. iPhone" style="font:inherit;padding:8px;border:1px solid var(--line);border-radius:8px"><button class="btn">Create key</button></form>` : `<p class="mute">You have ${MAX_KEYS} keys, the most allowed. Delete one to create another.</p>`}</details>`;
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
<h2>Use Clerk</h2>
<p>Connect <a href="/#connect">Claude</a> or <a href="/developers">Codex</a> to use video links in your chats.</p>
<p><a href="/app">Get the transcript directly</a> or set up the <a href="/app/ios">iPhone Shortcut</a>.</p>
${opts.own ? '<p><a class="btn ghost" href="/own">Run Clerk on your own computer, no monthly limit</a></p>' : ""}
${keysHtml}
<form method="post" action="/logout"><button class="btn ghost">Sign out</button></form>`,
  );
}

export function message(title: string, text: string, status = 400): Response {
  return page(title, `${nav(false)}<h1>${esc(title)}</h1><p>${esc(text)}</p><p><a href="/">Back to Clerk</a></p>`, status);
}

export const LOGO_PATH = "/favicon.png";
export const ICON_LINK = `<link rel="icon" href="${LOGO_PATH}" type="image/png" sizes="512x512">`;

export function legal(kind: "privacy" | "terms"): Response {
  const body =
    kind === "privacy"
      ? `<h1>Privacy</h1><p>We store your Google account id, email, name and picture to run your account, and a log of the links you send (for limits, debugging and abuse prevention) for 30 days.</p>
<p>Private Fleet results are cached only for your account. Disconnecting removes your encrypted Discomp key and private cache. Shared transcripts of public videos are cached and may be served to other users who send the same link. We do not sell data. Payments are handled by our payment provider. To delete your account, email us from your Google address.</p>`
      : `<h1>Terms</h1><p>Use Clerk only for content you have the right to access and process. You are responsible for how you use transcripts. The service is provided as is, without warranty. We may limit or end access for abuse.</p>`;
  const title = kind === "privacy" ? "Privacy policy | Clerk" : "Terms of use | Clerk";
  const desc =
    kind === "privacy"
      ? "What Clerk, the video transcript connector for Claude, stores about you, how long it keeps it and how to delete your account."
      : "The terms for using Clerk, the connector that turns public video links into transcripts for Claude.";
  const url = `https://clerk.discomp.cloud/${kind}`;
  const head =
    `<meta name="description" content="${esc(desc)}"><link rel="canonical" href="${url}">${ICON_LINK}` +
    `<meta property="og:type" content="website"><meta property="og:site_name" content="Clerk"><meta property="og:title" content="${esc(title)}">` +
    `<meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="https://clerk.discomp.cloud/og.png">` +
    `<meta name="twitter:card" content="summary"><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: title,
      url,
      description: desc,
      isPartOf: { "@id": "https://clerk.discomp.cloud/#website" },
    })}</script>`;
  return publicPage(`<title>${esc(title)}</title>${head}`, `<article class="legal wrap">${body}</article>`, "none");
}

/** Shown once, right after a key is created. */
export function newKeyPage(key: string): Response {
  return page(
    "Your new Clerk key",
    `${nav(true)}<h1>Your new API key</h1>
<div class="card"><p><b>Copy it now.</b> Clerk stores only a fingerprint of it, so this page is the only time you can see it.</p>
<p><input readonly value="${esc(key)}" style="width:100%;font:15px ui-monospace,Menlo,monospace;padding:10px;border:1px solid var(--line);border-radius:8px" aria-label="API key"></p>
<p class="mute">Anyone with this key can use your monthly transcripts. Keep it private and delete it when you’re done.</p></div>
<p><a class="btn" href="/app/ios">Set up the iPhone Shortcut</a> <a class="btn ghost" href="/developers/api">Read the API guide</a> <a href="/account#keys">Back to keys</a></p>`,
    200,
    { "Cache-Control": "no-store" },
  );
}
