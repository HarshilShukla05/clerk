import type { Env } from "./env";
import { reviewFailures, type RequestSample } from "./monitoring";
import { esc, page } from "./pages";

type Row = Record<string, any>;

const DAY = 86400;

/** One-series bar chart for the last N days, as inline SVG. Hover a bar for its value (no script: CSP blocks it). */
function bars(title: string, series: { day: string; n: number }[]): string {
  const max = Math.max(1, ...series.map((s) => s.n));
  const w = 18;
  const h = 90;
  const rects = series
    .map((s, i) => {
      const bh = s.n ? Math.max(3, Math.round((s.n / max) * h)) : 0;
      const x = i * (w + 2);
      const y = h - bh;
      const r = Math.min(4, bh / 2, w / 2);
      // Rounded top, square base on the axis.
      const d = bh
        ? `M${x},${h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${h}Z`
        : "";
      return `<g><rect x="${x}" y="0" width="${w}" height="${h}" fill="transparent"><title>${esc(s.day)}: ${s.n}</title></rect>${
        d ? `<path d="${d}" fill="var(--acc)"><title>${esc(s.day)}: ${s.n}</title></path>` : ""
      }</g>`;
    })
    .join("");
  const total = series.reduce((a, s) => a + s.n, 0);
  const vw = series.length * (w + 2) - 2;
  return `<div class="chart"><div class="row" style="justify-content:space-between"><b>${esc(title)}</b><span class="mute">${total} in ${series.length} days · max ${max}/day</span></div>
<svg viewBox="0 0 ${vw} ${h + 1}" preserveAspectRatio="none" role="img" aria-label="${esc(title)}">${rects}<line x1="0" x2="${vw}" y1="${h + 0.5}" y2="${h + 0.5}" stroke="var(--line)"/></svg>
<div class="row mute" style="justify-content:space-between;font-size:12px"><span>${esc(series[0]?.day ?? "")}</span><span>${esc(series[series.length - 1]?.day ?? "")}</span></div></div>`;
}

function fillDays(rows: Row[], days: number): { day: string; n: number }[] {
  const m = new Map(rows.map((r) => [r.day, Number(r.n) || 0]));
  const out: { day: string; n: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * DAY * 1000).toISOString().slice(0, 10);
    out.push({ day: d, n: m.get(d) ?? 0 });
  }
  return out;
}

const ago = (t: number) => {
  const s = Math.floor(Date.now() / 1000) - t;
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < DAY) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / DAY)}d ago`;
};

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^(www|m|mobile)\./, "");
  } catch {
    return "?";
  }
};

const tile = (label: string, value: string, sub = "") =>
  `<div class="tile"><div class="mute">${esc(label)}</div><div class="big">${esc(value)}</div><div class="mute small">${esc(sub)}</div></div>`;

export async function adminDashboard(env: Env): Promise<Response> {
  const now = Math.floor(Date.now() / 1000);
  const d1 = now - DAY;
  const d7 = now - 7 * DAY;
  const d14 = now - 14 * DAY;
  const q = (sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b);
  const res = await env.DB.batch([
    q(`SELECT COUNT(*) AS n, SUM(created_at > ?1) AS d1, SUM(created_at > ?2) AS d7 FROM users`, d1, d7),
    q(`SELECT COUNT(DISTINCT CASE WHEN created_at > ?1 THEN user_id END) AS a1, COUNT(DISTINCT user_id) AS a7 FROM requests WHERE created_at > ?2`, d1, d7),
    q(`SELECT COUNT(*) AS n, SUM(ok) AS ok, SUM(cache_hit) AS hits, AVG(CASE WHEN ok = 1 AND cache_hit = 0 THEN ms END) AS ms FROM requests WHERE created_at > ?1`, d1),
    q(`SELECT COUNT(*) AS n, COUNT(DISTINCT user_id) AS users FROM events WHERE type = 'connect'`),
    q(`SELECT date(created_at, 'unixepoch') AS day, COUNT(*) AS n FROM users WHERE created_at > ?1 GROUP BY day`, d14),
    q(`SELECT date(created_at, 'unixepoch') AS day, COUNT(*) AS n FROM requests WHERE ok = 1 AND created_at > ?1 GROUP BY day`, d14),
    q(`SELECT date(created_at, 'unixepoch') AS day, COUNT(DISTINCT user_id) AS n FROM requests WHERE created_at > ?1 GROUP BY day`, d14),
    q(`SELECT COALESCE(detail, '?') AS app, COUNT(*) AS n, MAX(created_at) AS last FROM events WHERE type = 'connect' GROUP BY app ORDER BY n DESC LIMIT 20`),
    q(`SELECT url, ok, error_code, created_at FROM requests WHERE created_at > ?1 ORDER BY created_at DESC LIMIT 5000`, d7),
    q(`SELECT e.type, e.detail, e.created_at, u.email FROM events e LEFT JOIN users u ON u.id = e.user_id ORDER BY e.created_at DESC LIMIT 25`),
    q(`SELECT r.url, r.ok, r.error_code, r.cache_hit, r.ms, r.created_at, u.email FROM requests r LEFT JOIN users u ON u.id = r.user_id ORDER BY r.created_at DESC LIMIT 25`),
    q(`SELECT u.email, COUNT(*) AS n, SUM(r.ok) AS ok, MAX(r.created_at) AS last FROM requests r JOIN users u ON u.id = r.user_id WHERE r.created_at > ?1 GROUP BY r.user_id ORDER BY n DESC LIMIT 15`, d7),
    q(`SELECT error_code, COUNT(*) AS n FROM requests WHERE ok = 0 AND created_at > ?1 GROUP BY error_code ORDER BY n DESC`, d1),
    q(`SELECT name, n FROM counters WHERE day = ?1`, new Date().toISOString().slice(0, 10)),
  ]);
  const r = res.map((x) => (x.results ?? []) as Row[]);
  const [users, active, reqs, conns, signupDays, txDays, activeDays, apps, urls, events, recent, top, errs, counters] = r;
  const s = await env.DISPATCHER.get(env.DISPATCHER.idFromName("global")).status();
  const review = reviewFailures(urls as RequestSample[], now);
  const missing = env.MONITORED_NODE && !s.nodes.some(n => n.id === env.MONITORED_NODE);

  const platforms = new Map<string, { n: number; ok: number }>();
  for (const u of urls) {
    const h = host(u.url);
    const p = platforms.get(h) ?? { n: 0, ok: 0 };
    p.n++;
    p.ok += u.ok ? 1 : 0;
    platforms.set(h, p);
  }
  const rq = reqs[0] ?? {};
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");

  const feed = [
    ...events.map((e) => ({
      t: e.created_at,
      who: e.email ?? "?",
      what: e.type === "signup" ? "signed up" : e.type === "connect" ? `connected ${e.detail ?? "an app"}` : "signed in on the website",
      cls: e.type,
    })),
    ...recent.map((x) => ({
      t: x.created_at,
      who: x.email ?? "?",
      what: `${x.ok ? (x.cache_hit ? "got (cached)" : "got") : `failed ${x.error_code ?? ""}`} ${host(x.url)} · ${x.ms} ms`,
      cls: x.ok ? "ok" : "err",
    })),
  ]
    .sort((a, b) => b.t - a.t)
    .slice(0, 40);

  const body = `<header><b>Clerk · live</b><span class="pill ${s.nodes.length ? "good" : "bad"}">${s.nodes.length ? `● ${s.nodes.length} node${s.nodes.length > 1 ? "s" : ""} online` : "● no nodes online"}</span></header>
${missing ? `<p role="alert"><b>${esc(env.MONITORED_NODE)} is offline.</b> Check the fetch node connection.</p>` : ""}
${review.elevated ? `<p role="alert"><b>Elevated service errors.</b> ${review.failures} of ${review.attempts} attempts failed in the last 15 minutes, excluding user and content errors.</p>` : ""}
<div class="tiles">
${tile("Users", String(users[0]?.n ?? 0), `+${users[0]?.d1 ?? 0} today · +${users[0]?.d7 ?? 0} this week`)}
${tile("Active users", String(active[0]?.a1 ?? 0), `${active[0]?.a7 ?? 0} in 7 days`)}
${tile("Transcripts, 24 h", String(rq.ok ?? 0), `${rq.n ?? 0} requests · ${pct(rq.ok ?? 0, rq.n ?? 0)} OK`)}
${tile("Cache hits, 24 h", pct(rq.hits ?? 0, rq.n ?? 0), "served without a fetch")}
${tile("Fresh fetch time", rq.ms ? `${(rq.ms / 1000).toFixed(1)} s` : "–", "average, 24 h")}
${tile("App connections", String(conns[0]?.n ?? 0), `${conns[0]?.users ?? 0} accounts`)}
</div>
<div class="grid">
${bars("New users per day", fillDays(signupDays, 14))}
${bars("Transcripts per day", fillDays(txDays, 14))}
${bars("Active users per day", fillDays(activeDays, 14))}
</div>
<div class="grid2">
<div><h2>Live activity</h2><table>${feed
    .map((f) => `<tr class="${f.cls}"><td class="mute nowrap">${ago(f.t)}</td><td>${esc(f.who)}</td><td>${esc(f.what)}</td></tr>`)
    .join("") || `<tr><td class="mute">No activity yet.</td></tr>`}</table></div>
<div>
<h2>Connected apps</h2><table><tr><th>App</th><th>Connections</th><th>Last</th></tr>${apps
    .map((a) => `<tr><td>${esc(a.app)}</td><td>${a.n}</td><td class="mute">${ago(a.last)}</td></tr>`)
    .join("") || `<tr><td class="mute" colspan="3">None yet.</td></tr>`}</table>
<h2>Platforms, 7 days</h2><table><tr><th>Site</th><th>Requests</th><th>OK</th></tr>${[...platforms.entries()]
    .sort((a, b) => b[1].n - a[1].n)
    .slice(0, 12)
    .map(([h, p]) => `<tr><td>${esc(h)}</td><td>${p.n}</td><td>${pct(p.ok, p.n)}</td></tr>`)
    .join("") || `<tr><td class="mute" colspan="3">None yet.</td></tr>`}</table>
<h2>Top users, 7 days</h2><table><tr><th>User</th><th>Requests</th><th>Last</th></tr>${top
    .map((t) => `<tr><td>${esc(t.email)}</td><td>${t.n}</td><td class="mute">${ago(t.last)}</td></tr>`)
    .join("") || `<tr><td class="mute" colspan="3">None yet.</td></tr>`}</table>
<h2>Errors, 24 h</h2><table>${errs.map((e) => `<tr><td>${esc(e.error_code)}</td><td>${e.n}</td></tr>`).join("") || `<tr><td class="mute">No errors.</td></tr>`}</table>
<h2>Daily failure review</h2>
<p class="mute small">By site and error, from the latest 5,000 requests. Compare the last 24 hours with the preceding six days.</p>
<table><tr><th>Site</th><th>Error</th><th>24 h</th><th>Prior 6 d</th></tr>${review.patterns.map(p =>
    `<tr><td>${esc(p.site)}</td><td>${esc(p.code)}</td><td>${p.count}</td><td>${p.previous}</td></tr>`
  ).join("") || `<tr><td class="mute" colspan="4">No failures in the last 24 hours.</td></tr>`}</table>
<h2>Nodes</h2><table><tr><th>Node</th><th>Busy</th><th>Up</th></tr>${s.nodes
    .map((n) => `<tr><td>${esc(n.id)} <span class="mute">v${esc(n.version)}</span></td><td>${n.busy}/${n.capacity}</td><td>${Math.round(n.connectedSec / 60)} min</td></tr>`)
    .join("")}</table><p class="mute small">Waiting for a slot: ${s.queued ?? 0} · App registrations today: ${counters.find((c) => c.name === "oauth_register")?.n ?? 0} of 300</p>
</div></div>`;

  return page("Clerk admin", body, 200, { "Cache-Control": "no-store", Refresh: "60" }, ADMIN_CSS);
}

const ADMIN_CSS = `main{max-width:1180px}
[role=alert]{border-left:4px solid #b3261e;padding:10px;background:var(--card)}
td{overflow-wrap:anywhere}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:20px}
.tile{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px}
.big{font-size:1.9rem;font-weight:700;letter-spacing:-.02em;line-height:1.2}.small{font-size:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px}
.chart{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px}
.chart svg{width:100%;height:110px;display:block;margin:10px 0 4px}.chart path:hover{opacity:.75}
.grid2{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:28px}@media (max-width:860px){.grid2{grid-template-columns:1fr}}
.pill{font-size:13px;padding:4px 10px;border-radius:99px;border:1px solid var(--line)}.pill.good{color:#2e7d4f}.pill.bad{color:#b3261e}
tr.signup td:last-child,tr.connect td:last-child{font-weight:600}tr.err td:last-child{color:#b3261e}.nowrap{white-space:nowrap}`;
