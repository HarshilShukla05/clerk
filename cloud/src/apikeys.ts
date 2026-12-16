import type { Env } from "./env";

/** Personal API keys: `clk_` + 32 base32 characters (160 bits). Only the SHA-256 is stored. */
export const MAX_KEYS = 5;
const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";

export interface ApiKeyRow {
  id: string;
  prefix: string;
  name: string;
  created_at: number;
  last_used_at: number | null;
}

export function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return "clk_" + [...bytes].map((b) => ALPHABET[b & 31]).join("");
}

export function looksLikeKey(s: string): boolean {
  return /^clk_[a-z2-7]{32}$/.test(s);
}

export async function hashKey(key: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function createKey(env: Env, userId: string, name: string): Promise<string | null> {
  const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ?1`).bind(userId).first<{ n: number }>();
  if ((n?.n ?? 0) >= MAX_KEYS) return null;
  const key = newKey();
  await env.DB.prepare(`INSERT INTO api_keys (id, user_id, hash, prefix, name, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)`)
    .bind(crypto.randomUUID(), userId, await hashKey(key), key.slice(0, 8), name.slice(0, 40) || "Key", Math.floor(Date.now() / 1000))
    .run();
  return key;
}

export async function listKeys(env: Env, userId: string): Promise<ApiKeyRow[]> {
  const r = await env.DB.prepare(`SELECT id, prefix, name, created_at, last_used_at FROM api_keys WHERE user_id = ?1 ORDER BY created_at`)
    .bind(userId)
    .all<ApiKeyRow>();
  return r.results ?? [];
}

export async function revokeKey(env: Env, userId: string, id: string): Promise<void> {
  await env.DB.prepare(`DELETE FROM api_keys WHERE id = ?1 AND user_id = ?2`).bind(id, userId).run();
}

/** The user id for a key, or null. Updates last_used_at at most once an hour. */
export async function userForKey(env: Env, ctx: ExecutionContext, key: string): Promise<string | null> {
  if (!looksLikeKey(key)) return null;
  const row = await env.DB.prepare(`SELECT id, user_id, last_used_at FROM api_keys WHERE hash = ?1`)
    .bind(await hashKey(key))
    .first<{ id: string; user_id: string; last_used_at: number | null }>();
  if (!row) return null;
  const now = Math.floor(Date.now() / 1000);
  if (!row.last_used_at || now - row.last_used_at > 3600) {
    ctx.waitUntil(env.DB.prepare(`UPDATE api_keys SET last_used_at = ?1 WHERE id = ?2`).bind(now, row.id).run().catch(() => {}));
  }
  return row.user_id;
}
