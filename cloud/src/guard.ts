import { cleanupBatches } from "./batches";
import type { Env } from "./env";

/**
 * Abuse limits in front of the routes that need no token.
 * - Browser sign-in steps get a per-IP limit.
 * - New OAuth clients share a daily budget: on the free plan KV allows 1,000 writes a day,
 *   so a flood of fake registrations must not use it up for real users.
 * The token endpoint is not limited per IP: AI apps call it from a few shared server IPs.
 */
const REGISTRATIONS_PER_DAY = 300;

const BROWSER_STEPS = new Set(["/authorize", "/login", "/auth/google/callback", "/oauth/google/callback"]);

export async function guard(req: Request, env: Env): Promise<Response | null> {
  const path = new URL(req.url).pathname;
  if (BROWSER_STEPS.has(path) && env.AUTH_RATE) {
    const ip = req.headers.get("CF-Connecting-IP") || "unknown";
    const { success } = await env.AUTH_RATE.limit({ key: ip });
    if (!success) return tooMany("Too many sign-in attempts. Wait a minute and try again.");
  }
  if (path === "/oauth/register" && req.method === "POST") {
    if (!(await bump(env, "oauth_register", REGISTRATIONS_PER_DAY))) {
      return Response.json(
        { error: "temporarily_unavailable", error_description: "New app registrations are paused for today. Try again tomorrow." },
        { status: 429, headers: { "Retry-After": "3600" } },
      );
    }
  }
  return null;
}

/** Add one to today's counter. False when the counter is already at the limit. */
export async function bump(env: Env, name: string, limit: number): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const row = await env.DB.prepare(
    `INSERT INTO counters (name, day, n) VALUES (?1, ?2, 1)
     ON CONFLICT(name, day) DO UPDATE SET n = n + 1 RETURNING n`,
  )
    .bind(name, day)
    .first<{ n: number }>();
  return (row?.n ?? 0) <= limit;
}

function tooMany(text: string): Response {
  return new Response(text, { status: 429, headers: { "Retry-After": "60", "Content-Type": "text/plain; charset=utf-8" } });
}

/** Activity feed for the admin dashboard. Never throws. */
export async function recordEvent(env: Env, type: "signup" | "connect" | "signin", userId: string | null, detail?: string) {
  await env.DB.prepare(`INSERT INTO events (id, type, user_id, detail, created_at) VALUES (?1, ?2, ?3, ?4, ?5)`)
    .bind(crypto.randomUUID(), type, userId, detail?.slice(0, 200) ?? null, Math.floor(Date.now() / 1000))
    .run()
    .catch((e) => console.error("event failed", e));
}

/** Daily clean-up: keep request logs 30 days (as the privacy page says). */
export async function cleanup(env: Env) {
  const now = Math.floor(Date.now() / 1000);
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM requests WHERE created_at < ?1`).bind(now - 30 * 86400),
    env.DB.prepare(`DELETE FROM durations WHERE expires_at < ?1`).bind(now),
    env.DB.prepare(`DELETE FROM counters WHERE day < ?1`).bind(new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10)),
    env.DB.prepare(`DELETE FROM events WHERE created_at < ?1`).bind(now - 365 * 86400),
  ]);
  await cleanupBatches(env, now);
}
