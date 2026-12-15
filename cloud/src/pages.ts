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
:root{--ink:#0b0b10;--ink2:#14141c;--txt:#f4f2ee;--dim:#a3a1ad;--line:#262633;--hot:#ff5a36;--vio:#8b5cf6;--lime:#c6f432}
*{box-sizing:border-box}html,body{margin:0;background:var(--ink);color:var(--txt);font:17px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit}
.wrap{position:relative;min-height:100vh;overflow:hidden;display:flex;flex-direction:column}
.glow{position:absolute;inset:-30% -10% auto;height:90vh;background:radial-gradient(40% 50% at 25% 40%,rgba(255,90,54,.28),transparent 70%),radial-gradient(35% 45% at 75% 30%,rgba(139,92,246,.30),transparent 70%);filter:blur(20px);pointer-events:none}
nav{position:relative;display:flex;justify-content:space-between;align-items:center;max-width:1160px;width:100%;margin:0 auto;padding:22px 24px}
.logo{font-weight:800;font-size:20px;letter-spacing:-.03em;text-decoration:none;display:flex;gap:8px;align-items:center}
.logo i{width:22px;height:22px;border-radius:7px;background:linear-gradient(135deg,var(--hot),var(--vio));display:inline-block;transform:rotate(-8deg)}
nav .links{display:flex;gap:20px;font-size:15px;color:var(--dim)}nav .links a{text-decoration:none}nav .links a:hover{color:var(--txt)}
.hero{position:relative;flex:1;display:grid;grid-template-columns:1.05fr .95fr;gap:56px;align-items:center;max-width:1160px;width:100%;margin:0 auto;padding:24px 24px 56px}
.kicker{display:inline-flex;gap:8px;align-items:center;font-size:13px;font-weight:600;letter-spacing:.02em;color:var(--lime);border:1px solid #2c3313;background:rgba(198,244,50,.06);padding:6px 12px;border-radius:99px}
h1{font-size:clamp(40px,5.4vw,68px);line-height:.98;letter-spacing:-.045em;margin:18px 0 18px;font-weight:850}
h1 em{font-style:normal;background:linear-gradient(100deg,var(--hot),#ff8a3d 40%,var(--vio));-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{font-size:clamp(17px,1.6vw,20px);color:var(--dim);max-width:34em;margin:0 0 26px}.sub b{color:var(--txt);font-weight:600}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 30px}.chips span{font-size:13px;color:var(--txt);background:var(--ink2);border:1px solid var(--line);padding:5px 11px;border-radius:99px}
.cta{background:var(--ink2);border:1px solid var(--line);border-radius:16px;padding:8px 8px 8px 16px;display:flex;align-items:center;gap:10px;max-width:520px}
.cta code{flex:1;font:15px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--txt);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.btn{border:0;cursor:pointer;font:inherit;font-weight:700;font-size:15px;padding:11px 18px;border-radius:11px;background:var(--txt);color:var(--ink);white-space:nowrap;transition:transform .15s}
.btn:hover{transform:translateY(-1px)}.btn.done{background:var(--lime)}
.steps{display:flex;flex-wrap:wrap;gap:6px 18px;margin:16px 0 0;padding:0;list-style:none;font-size:14px;color:var(--dim)}.steps b{color:var(--txt)}
.steps li::before{content:attr(data-n);display:inline-grid;place-items:center;width:20px;height:20px;margin-right:7px;border-radius:99px;background:var(--line);color:var(--txt);font-size:12px;font-weight:700}
.alt{margin-top:14px;font-size:13px;color:var(--dim)}.alt code{font:12.5px ui-monospace,Menlo,monospace;color:var(--txt);background:var(--ink2);border:1px solid var(--line);padding:2px 7px;border-radius:6px}
.free{margin-top:22px;font-size:14px;color:var(--dim)}.free b{color:var(--txt)}
/* chat demo */
.phone{position:relative;background:linear-gradient(180deg,#17171f,#101016);border:1px solid var(--line);border-radius:28px;padding:22px 18px;box-shadow:0 40px 120px -30px rgba(139,92,246,.45),0 0 0 1px rgba(255,255,255,.02) inset;transform:rotate(1.5deg)}
.bar{display:flex;gap:6px;margin:0 4px 18px}.bar i{width:9px;height:9px;border-radius:99px;background:#2c2c38}
.msg{max-width:88%;padding:12px 15px;border-radius:18px;font-size:15px;line-height:1.45;margin:0 0 12px;opacity:0;animation:pop .5s cubic-bezier(.2,.8,.2,1) forwards}
.me{margin-left:auto;background:linear-gradient(135deg,var(--hot),#ff7a3d);color:#fff;border-bottom-right-radius:6px;animation-delay:.3s}
.me u{text-decoration:none;opacity:.9;font-size:13.5px;display:block;margin-top:3px;word-break:break-all}
.tool{display:flex;gap:9px;align-items:center;font-size:13px;color:var(--dim);margin:0 0 12px;opacity:0;animation:pop .4s forwards 1.2s}
.tool i{width:14px;height:14px;border-radius:99px;border:2px solid var(--lime);border-right-color:transparent;animation:spin .8s linear 1.2s 3}
.tool b{color:var(--lime);font-weight:600}
.ai{background:var(--ink2);border:1px solid var(--line);border-bottom-left-radius:6px;animation-delay:2.9s}
.ai q{display:block;quotes:none;color:var(--dim);font-size:14px;border-left:2px solid var(--vio);padding-left:10px;margin:8px 0}
.ai ul{margin:6px 0 0;padding-left:18px}.ai li{margin:2px 0}
.cursor{display:inline-block;width:8px;height:16px;background:var(--txt);vertical-align:-3px;margin-left:2px;animation:blink 1s steps(1) infinite}
.tag{position:absolute;right:-12px;top:-14px;background:var(--lime);color:#111;font-weight:800;font-size:13px;padding:7px 12px;border-radius:12px;transform:rotate(6deg);box-shadow:0 10px 30px -10px rgba(198,244,50,.6)}
footer{position:relative;max-width:1160px;width:100%;margin:0 auto;padding:18px 24px 28px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;font-size:13px;color:var(--dim)}footer a{text-decoration:none;margin-left:16px}footer a:hover{color:var(--txt)}
@keyframes pop{from{opacity:0;transform:translateY(10px) scale(.98)}to{opacity:1;transform:none}}
@keyframes spin{to{transform:rotate(360deg)}}@keyframes blink{50%{opacity:0}}
@media (max-width:900px){.hero{grid-template-columns:1fr;gap:40px;padding-top:8px}.phone{transform:none}nav .links a.hide{display:none}}
@media (prefers-reduced-motion:reduce){.msg,.tool{animation:none;opacity:1}.tool i,.cursor{animation:none}}
`;

export async function landing(base: string, signedIn: boolean): Promise<Response> {
  const mcp = `${base}/mcp`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Clerk: your AI can't watch reels. Now it can read them.</title>
<meta name="description" content="Paste any reel, Short, TikTok or YouTube link into Claude. Clerk drops the transcript into the chat. Free to start.">
<meta property="og:title" content="Clerk: paste a reel, your AI reads it"><meta property="og:description" content="Transcripts of any reel, Short, TikTok or YouTube video, right inside Claude. Free to start.">
<meta property="og:url" content="${esc(base)}"><meta name="theme-color" content="#0b0b10">
<style>${LANDING_CSS}</style></head><body><div class="wrap"><div class="glow"></div>
<nav><a class="logo" href="/"><i></i>Clerk</a><div class="links"><a class="hide" href="#how">How it works</a><a href="${signedIn ? "/account" : "/login"}">${signedIn ? "Your account" : "Sign in"}</a></div></nav>
<section class="hero">
<div>
<span class="kicker">● Live for Claude · Free to start</span>
<h1>Your AI can't watch reels.<br><em>Now it can read them.</em></h1>
<p class="sub">Paste any <b>reel, Short, TikTok or YouTube</b> link into Claude. Clerk drops the full transcript into the chat in seconds, so you can summarize it, quote it, fact-check it or turn it into your next post.</p>
<div class="chips"><span>Instagram</span><span>YouTube</span><span>TikTok</span><span>X</span><span>LinkedIn</span><span>Facebook</span><span>Podcasts</span><span>+20 more</span></div>
<div class="cta" id="how"><code>${esc(mcp)}</code><button class="btn" data-copy="${esc(mcp)}">Copy URL</button></div>
<ol class="steps"><li data-n="1">Claude → <b>Settings → Connectors</b></li><li data-n="2"><b>Add custom connector</b>, paste</li><li data-n="3"><b>Connect</b> with Google</li></ol>
<p class="alt">Claude Code: <code>claude mcp add --transport http clerk ${esc(mcp)}</code></p>
<p class="free"><b>${PLANS.free.monthlyTranscripts} free transcripts a month.</b> No card. Popular reels come back instantly.</p>
</div>
<div class="phone" aria-label="Example chat">
<span class="tag">⚡ ~10 s</span>
<div class="bar"><i></i><i></i><i></i></div>
<div class="msg me">What are the 3 tips in this reel? Make it a LinkedIn post.<u>instagram.com/reel/C9xQ…</u></div>
<div class="tool"><i></i><span><b>Clerk</b> · getting the transcript…</span></div>
<div class="msg ai">Here is what she says:<q>“Tip one: write the hook last. Tip two: one idea per slide. Tip three: post when your audience is commuting…”</q>
<b>Draft post</b><ul><li>Write the hook last ✍️</li><li>One idea per slide</li><li>Post at commute time 🚆</li></ul><span class="cursor"></span></div>
</div>
</section>
<footer><span>Public posts only. Transcripts are cached and shared, so a popular reel is instant.</span><span><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/status">Status</a></span></footer>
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
