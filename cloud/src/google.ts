import type { Env } from "./env";

export interface GoogleProfile {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of arr) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function googleClientId(env: Env): string {
  return env.OAUTH_CLIENT_ID || env.GOOGLE_CLIENT_ID || "";
}

function googleClientSecret(env: Env): string {
  return env.OAUTH_CLIENT_SECRET || env.GOOGLE_CLIENT_SECRET || "";
}

export function newVerifier(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function challenge(verifier: string): Promise<string> {
  return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
}

/** Test hooks work only when the service runs on localhost. */
function testHook(env: Env, v?: string): string | undefined {
  return v && /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(env.PUBLIC_URL || "") ? v : undefined;
}

export async function googleAuthorizeUrl(env: Env, redirectUri: string, state: string, verifier: string): Promise<string> {
  const u = new URL(testHook(env, env.GOOGLE_AUTH_URL) || AUTH_URL);
  u.searchParams.set("client_id", googleClientId(env));
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", "openid email profile");
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", await challenge(verifier));
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("prompt", "select_account");
  return u.toString();
}

/**
 * Exchange the code for tokens and read the ID token. The token comes straight
 * from Google's token endpoint over TLS with our client secret, so its claims
 * are trusted without a separate signature check (OIDC Core 3.1.3.7).
 */
export async function exchangeGoogleCode(env: Env, code: string, redirectUri: string, verifier: string): Promise<GoogleProfile> {
  const tokenUrl = testHook(env, env.GOOGLE_TOKEN_URL);
  const res = await fetch(tokenUrl || TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: googleClientId(env),
      client_secret: googleClientSecret(env),
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed: HTTP ${res.status}`);
  const tok = (await res.json()) as { id_token?: string };
  if (!tok.id_token) throw new Error("Google returned no id_token");
  const payload = JSON.parse(new TextDecoder().decode(b64decode(tok.id_token.split(".")[1]))) as GoogleProfile & { aud: string; iss: string; exp: number };
  if (payload.aud !== googleClientId(env)) throw new Error("id_token audience mismatch");
  if (!tokenUrl && payload.iss !== "https://accounts.google.com" && payload.iss !== "accounts.google.com") throw new Error("id_token issuer mismatch");
  if (payload.exp * 1000 < Date.now() - 60_000) throw new Error("id_token expired");
  if (payload.email_verified === false) throw new Error("Google email is not verified");
  return payload;
}

function b64decode(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
