import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { Dispatcher } from "./dispatcher";

export interface Env {
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  DB: D1Database;
  STORE: R2Bucket;
  AI: Ai;
  DISPATCHER: DurableObjectNamespace<Dispatcher>;
  USER_RATE?: RateLimit;

  PUBLIC_URL: string;
  ADMIN_EMAILS: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  SESSION_SECRET: string;
  NODE_TOKEN: string;
  DODO_ENV?: string;
  DODO_API_KEY?: string;
  DODO_WEBHOOK_SECRET?: string;
  DODO_PRODUCT_ID?: string;

  /** Test hooks only. Never set in production. */
  GOOGLE_AUTH_URL?: string;
  GOOGLE_TOKEN_URL?: string;
  STT_FAKE?: string;
}

export interface UserProps extends Record<string, unknown> {
  userId: string;
  email: string;
}
