import type { Env } from "./env";
import { currentPeriod, planFor, type Plan } from "./plans";

export interface User {
  id: string;
  google_sub: string;
  email: string;
  name: string | null;
  picture: string | null;
  plan: string;
  plan_until: number | null;
  billing_customer_id: string | null;
  billing_subscription_id: string | null;
  created_at: number;
}

export async function upsertGoogleUser(
  env: Env,
  g: { sub: string; email: string; name?: string; picture?: string },
): Promise<User & { isNew: boolean }> {
  const now = Math.floor(Date.now() / 1000);
  const existed = await env.DB.prepare(`SELECT 1 AS x FROM users WHERE google_sub = ?1`).bind(g.sub).first();
  await env.DB.prepare(
    `INSERT INTO users (id, google_sub, email, name, picture, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(google_sub) DO UPDATE SET email = excluded.email, name = excluded.name, picture = excluded.picture`,
  )
    .bind(crypto.randomUUID(), g.sub, g.email, g.name ?? null, g.picture ?? null, now)
    .run();
  const u = await env.DB.prepare(`SELECT * FROM users WHERE google_sub = ?1`).bind(g.sub).first<User>();
  if (!u) throw new Error("user upsert failed");
  return { ...u, isNew: !existed };
}

export function getUser(env: Env, id: string): Promise<User | null> {
  return env.DB.prepare(`SELECT * FROM users WHERE id = ?1`).bind(id).first<User>();
}

export async function getUsage(env: Env, userId: string): Promise<{ transcripts: number; audio_seconds: number }> {
  const row = await env.DB.prepare(`SELECT transcripts, audio_seconds FROM usage WHERE user_id = ?1 AND period = ?2`)
    .bind(userId, currentPeriod())
    .first<{ transcripts: number; audio_seconds: number }>();
  return row ?? { transcripts: 0, audio_seconds: 0 };
}

export async function addUsage(env: Env, userId: string, audioSeconds: number) {
  await env.DB.prepare(
    `INSERT INTO usage (user_id, period, transcripts, audio_seconds) VALUES (?1, ?2, 1, ?3)
     ON CONFLICT(user_id, period) DO UPDATE SET transcripts = transcripts + 1, audio_seconds = audio_seconds + ?3`,
  )
    .bind(userId, currentPeriod(), Math.round(audioSeconds))
    .run();
}

export async function accountSummary(env: Env, user: User): Promise<{ plan: Plan; used: number; left: number }> {
  const plan = planFor(user.plan, user.plan_until);
  const { transcripts } = await getUsage(env, user.id);
  return { plan, used: transcripts, left: Math.max(0, plan.monthlyTranscripts - transcripts) };
}

export async function logRequest(
  env: Env,
  r: { userId?: string; url: string; key?: string; cacheHit: boolean; ok: boolean; errorCode?: string; ms: number; nodeId?: string },
) {
  await env.DB.prepare(
    `INSERT INTO requests (id, user_id, url, key, cache_hit, ok, error_code, ms, node_id, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
  )
    .bind(
      crypto.randomUUID(),
      r.userId ?? null,
      r.url.slice(0, 500),
      r.key ?? null,
      r.cacheHit ? 1 : 0,
      r.ok ? 1 : 0,
      r.errorCode ?? null,
      Math.round(r.ms),
      r.nodeId ?? null,
      Math.floor(Date.now() / 1000),
    )
    .run();
}
