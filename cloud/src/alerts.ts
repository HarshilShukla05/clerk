import type { Env } from "./env";
import { elevated, reviewFailures, serviceErrors, type RequestSample } from "./monitoring";

const endpoint = "https://api.github.com/repos/HarshilShukla05/clerk/issues";
const day = 86400;
const stamp = (time: number) => new Date(time * 1000).toISOString();

async function github<T>(token: string, path: string, payload?: object): Promise<T> {
  const response = await fetch(endpoint + path, {
    method: payload ? "POST" : "GET",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + token,
      "User-Agent": "clerk-monitor",
      "Content-Type": "application/json",
      Accept: "application/vnd.github+json",
    },
    body: payload && JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Monitor GitHub request failed with HTTP " + response.status);
  return response.json<T>();
}

// An open task stays authoritative across days and deploys. Bound the scan and
// fail closed if it would be unsafe to conclude that a ticket is missing.
async function openTasks(token: string) {
  const titles = new Map<string, number>();
  for (let page = 1; page <= 5; page++) {
    const issues = await github<{ title: string; number: number; pull_request?: unknown }[]>(token, "?state=open&per_page=100&page=" + page);
    for (const issue of issues) if (!issue.pull_request) titles.set(issue.title, issue.number);
    if (issues.length < 100) return titles;
  }
  throw new Error("Monitor could not finish scanning open tasks");
}

async function reviewDay(db: D1Database, token: string, end: number) {
  const rows = await db.prepare(
    "SELECT url, ok, error_code, created_at FROM requests WHERE ok=0 AND created_at>=?1 AND created_at<?2 ORDER BY created_at DESC LIMIT 5001",
  ).bind(end - 7 * day, end).all<RequestSample>();
  const report = reviewFailures(rows.results.slice(0, 5000), end - 1);
  const tasks = report.patterns.filter(g => !g.previous && serviceErrors.has(g.code));
  if (!tasks.length) return true;
  const open = await openTasks(token);
  let created = 0;
  for (const group of tasks) {
    const title = "[Clerk] " + group.site + " · " + group.code;
    if (open.has(title)) continue;
    // Resume on the next tick instead of producing a burst of notifications.
    if (created >= 3) return false;
    const sample = rows.results.length > 5000 ? " (latest 5,000 failures sampled)" : "";
    const body = group.count + (group.count === 1 ? " service failure on " : " service failures on ") + stamp(end - day).slice(0, 10) + " UTC" + sample +
      ". Check the failure breakdown in Clerk admin before attempting a fix.";
    await github(token, "", { title, body });
    created++;
  }
  return true;
}

export async function runMonitor(env: Env, now: number) {
  const token = env.CLERK_ISSUES_TOKEN ?? "";
  if (!token) return;
  const db = env.DB;
  // A second delivery for this schedule must not create a second issue.
  const lease = await db.prepare(
    "INSERT INTO monitor_state(name,value) VALUES('tick',?1) ON CONFLICT(name) DO UPDATE SET value=excluded.value WHERE value < excluded.value RETURNING value",
  ).bind(now).first();
  if (!lease) return;
  const state = new Map((await db.prepare("SELECT name,value FROM monitor_state")
    .all<{ name: string; value: number }>()).results.map(row => [row.name, row.value]));
  const save = (name: string, value: number) => db.prepare(
    "INSERT OR REPLACE INTO monitor_state(name,value) VALUES(?1,?2)",
  ).bind(name, value).run();

  async function incident(name: string, active: boolean, title: string, detail: string) {
    // A negative timestamp marks an unconfirmed creation. If GitHub accepted the
    // POST but we lost its response, locate the original issue before retrying.
    let number = state.get(name) ?? 0;
    if (!active && !number) return;
    if (number <= 0) {
      const started = number < 0 ? -number : now;
      const subject = title + " · " + stamp(started);
      if (number < 0) {
        number = (await openTasks(token)).get(subject) ?? 0;
      } else {
        await save(name, -started);
      }
      if (active && !number) {
        const issue = await github<{ number: number }>(token, "", { title: subject, body: detail });
        number = issue.number;
      }
      await save(name, number);
    }
    if (!active && number) {
      await github(token, "/" + number + "/comments", { body: "Alert cleared at " + stamp(now) + ". " + detail });
      await save(name, 0);
    }
  }

  async function checkNode() {
    if (!env.MONITORED_NODE) return;
    const dispatcher = env.DISPATCHER.get(env.DISPATCHER.idFromName("global"));
    const { nodes } = await dispatcher.status();
    const online = nodes.some(node => node.id === env.MONITORED_NODE);
    await incident("node", !online, "[Clerk] Monitored node offline",
      online ? "The monitored node reconnected." : "The monitored node is missing from the dispatcher. Check its connection.");
  }

  async function checkRate() {
    const { results } = await db.prepare(
      "SELECT ok,error_code,COUNT(*) AS n FROM requests WHERE created_at>?1 AND created_at<=?2 GROUP BY ok,error_code",
    ).bind(now - 900, now).all<{ ok: number; error_code: string; n: number }>();
    let failures = 0, successes = 0;
    for (const row of results) {
      if (row.ok) successes += row.n;
      else if (serviceErrors.has(row.error_code)) failures += row.n;
    }
    const attempts = failures + successes;
    await incident("rate", elevated(failures, attempts), "[Clerk] Elevated transcript failures",
      failures + " service failures in " + attempts + " eligible requests in the last 15 minutes.");
  }

  async function daily() {
    const end = now - now % day;
    if ((state.get("review") ?? 0) < end && await reviewDay(db, token, end)) await save("review", end);
  }

  // A dispatcher outage or one failed delivery must not suppress the other checks.
  const checks = await Promise.allSettled([checkNode(), checkRate(), daily()]);
  if (checks.some(r => r.status === "rejected")) throw new Error("Clerk monitoring check failed. Check bindings and GitHub Issues access.");
}
