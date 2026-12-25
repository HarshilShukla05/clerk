import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { BatchRunner } from "./batchrunner";
import type { Dispatcher } from "./dispatcher";

export interface Env {
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  DB: D1Database;
  /** Optional (R2 needs a payment method on file). With AI, it lets the service transcribe audio itself. */
  STORE?: R2Bucket;
  AI?: Ai;
  /** "0" turns off cloud speech-to-text even when STORE and AI exist. */
  CLOUD_STT?: string;
  /** Comma-separated sites to refuse at once, e.g. "tiktok.com" while no node can reach it. */
  UNAVAILABLE_SITES?: string;
  MONITORED_NODE?: string;
  /** Optional secret, limited to Issues on the Clerk repository. */
  CLERK_ISSUES_TOKEN?: string;
  DISPATCHER: DurableObjectNamespace<Dispatcher>;
  /** One object per profile or multi-link batch (src/batchrunner.ts). */
  BATCH_RUNNER: DurableObjectNamespace<BatchRunner>;
  /** Worker version metadata (wrangler version_metadata binding). */
  CF_VERSION_METADATA?: { id: string; tag?: string; timestamp?: string };
  USER_RATE?: RateLimit;
  /** Per-IP limit for sign-in and OAuth endpoints that need no token. */
  AUTH_RATE?: RateLimit;

  PUBLIC_URL: string;
  ADMIN_EMAILS: string;
  /** Google OAuth client. OAUTH_* is the current name; GOOGLE_* still works. */
  OAUTH_CLIENT_ID?: string;
  OAUTH_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  DISCOMP_IMAGE?: string;
  DISCOMP_KEY_SECRET?: string;
  /** Comma-separated user IDs. When set, only these users see "Your machine". Delete it to open the plan to everyone. */
  DISCOMP_PILOT_USERS?: string;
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
