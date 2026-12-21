import type { Env } from "./env";

/** Signed cookie for the website (/account). Separate from MCP OAuth tokens. */
const COOKIE = "__Host-clerk_session";
const MAX_AGE = 30 * 24 * 3600;

async function key(env: Env) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(env.SESSION_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

const enc = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function sign(env: Env, value: string): Promise<string> {
  return `${value}.${enc(await crypto.subtle.sign("HMAC", await key(env), new TextEncoder().encode(value)))}`;
}

export async function verify(env: Env, signed: string): Promise<string | null> {
  const i = signed.lastIndexOf(".");
  if (i < 0) return null;
  const value = signed.slice(0, i);
  const expected = await sign(env, value);
  // Constant-time compare.
  if (expected.length !== signed.length) return null;
  let diff = 0;
  for (let j = 0; j < expected.length; j++) diff |= expected.charCodeAt(j) ^ signed.charCodeAt(j);
  return diff === 0 ? value : null;
}

export function readCookie(req: Request, name: string): string | null {
  const c = req.headers.get("Cookie") || "";
  for (const part of c.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}

export async function sessionCookie(env: Env, userId: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  const v = await sign(env, `${userId}|${exp}`);
  return `${COOKIE}=${encodeURIComponent(v)}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
}

export const clearSessionCookie = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

export async function sessionUserId(env: Env, req: Request): Promise<string | null> {
  const raw = readCookie(req, COOKIE);
  if (!raw) return null;
  const v = await verify(env, raw);
  if (!v) return null;
  const [userId, exp] = v.split("|");
  return Number(exp) * 1000 > Date.now() ? userId : null;
}

/**
 * True for a form post from Clerk's own pages. Browsers send Sec-Fetch-Site; the Origin header is
 * "null" on our pages (Referrer-Policy: no-referrer), so it is only a fallback.
 */
export function sameOrigin(req: Request, base: string): boolean {
  const site = req.headers.get("Sec-Fetch-Site");
  if (site) return site === "same-origin";
  return req.headers.get("Origin") === new URL(base).origin;
}
