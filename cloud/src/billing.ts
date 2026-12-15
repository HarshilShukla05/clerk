import type { User } from "./db";
import type { Env } from "./env";
import { message } from "./pages";

export function billingReady(env: Env): boolean {
  return !!(env.DODO_API_KEY && env.DODO_PRODUCT_ID && env.DODO_WEBHOOK_SECRET);
}

export async function billingCheckout(env: Env, _user: User, _base: string): Promise<Response> {
  if (!billingReady(env)) return message("Coming soon", "Paid plans are not open yet.", 503);
  return message("Coming soon", "Paid plans are not open yet.", 503);
}

export async function billingWebhook(_req: Request, env: Env): Promise<Response> {
  if (!billingReady(env)) return new Response("billing not configured", { status: 503 });
  return new Response("not implemented", { status: 501 });
}
