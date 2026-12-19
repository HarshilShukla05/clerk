import OAuthProvider, { AuthorizationError, CimdFetchError } from "@cloudflare/workers-oauth-provider";
import { accountSummary, getUser, upsertGoogleUser } from "./db";
import type { Env, UserProps } from "./env";
import { exchangeGoogleCode, googleAuthorizeUrl, newVerifier } from "./google";
import { handleMcp } from "./mcp";
import { accountPage, consentPage, legal, message, newKeyPage, page, esc } from "./pages";
import { clearSessionCookie, readCookie, sessionCookie, sessionUserId, sign, verify } from "./session";
import { billingCheckout, billingWebhook, billingReady } from "./billing";
import { runMonitor } from "./alerts";
import { adminDashboard } from "./admin";
import { cleanup, guard, recordEvent } from "./guard";
import { sitePage } from "./site";
import { nodeStt } from "./nodestt";
import { createKey, listKeys, revokeKey } from "./apikeys";
import { handleApi } from "./api";
import { appRoute } from "./app";

export { Dispatcher } from "./dispatcher";

const base = (env: Env, req: Request) => (env.PUBLIC_URL || new URL(req.url).origin).replace(/\/$/, "");

/** /mcp: reached only with a valid OAuth access token. */
const apiHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (!env.PUBLIC_URL) env.PUBLIC_URL = new URL(request.url).origin;
    const props = (ctx as unknown as { props: UserProps }).props;
    return handleMcp(request, env, ctx, props);
  },
};

const MCP_CALLBACK = "/oauth/google/callback";
const WEB_CALLBACK = "/auth/google/callback";
const LOGIN_COOKIE = "__Host-clerk_login";

const defaultHandler = {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (!env.PUBLIC_URL) env.PUBLIC_URL = new URL(req.url).origin;
    const url = new URL(req.url);
    const B = base(env, req);
    try {
      const site = await sitePage(url.pathname, req.method);
      if (site) return site;
      const api = await handleApi(req, env, ctx, url.pathname);
      if (api) return api;
      const app = await appRoute(req, env, url);
      if (app) return app;
      switch (`${req.method} ${url.pathname}`) {
        case "HEAD /privacy":
        case "GET /privacy":
          return legal("privacy");
        case "HEAD /terms":
        case "GET /terms":
          return legal("terms");
        case "GET /health":
          return new Response("ok");
        case "HEAD /status":
        case "GET /status": {
          // Cached for 30 s, so a flood of status checks costs almost nothing.
          const cache = (caches as unknown as { default: Cache }).default;
          const hit = await cache.match(req.url);
          if (hit) return hit;
          const res = await status(env);
          res.headers.set("Cache-Control", "public, max-age=30");
          ctx.waitUntil(cache.put(req.url, res.clone()));
          return res;
        }

        // ---- MCP OAuth: consent, then Google ----
        case "GET /authorize": {
          const oauth = env.OAUTH_PROVIDER;
          const request = await oauth.parseAuthRequest(req);
          const details = await oauth.describeConsent(request);
          const consent = await oauth.beginConsent(request);
          const res = consentPage(details, consent.handle);
          consent.headers.forEach((v, k) => res.headers.append(k, v));
          return res;
        }
        case "POST /authorize": {
          const oauth = env.OAUTH_PROVIDER;
          const form = await req.formData();
          const handle = String(form.get("handle") ?? "");
          if (form.get("decision") !== "approve") {
            const denied = await oauth.denyConsent(req, handle);
            return new Response(null, { status: 302, headers: denied.headers });
          }
          const approved = await oauth.approveConsent(req, handle);
          const verifier = newVerifier();
          const { state, headers } = await oauth.beginUpstream(approved.request, { data: { verifier }, headers: approved.headers });
          headers.set("Location", await googleAuthorizeUrl(env, B + MCP_CALLBACK, state, verifier));
          return new Response(null, { status: 302, headers });
        }
        case `GET ${MCP_CALLBACK}`: {
          const oauth = env.OAUTH_PROVIDER;
          const { request: original, data, headers } = await oauth.finishUpstream<{ verifier: string }>(req);
          if (url.searchParams.get("error") || !url.searchParams.get("code")) {
            const { authorizationErrorRedirect } = await import("@cloudflare/workers-oauth-provider");
            headers.set("Location", authorizationErrorRedirect(original, "access_denied"));
            return new Response(null, { status: 302, headers });
          }
          const g = await exchangeGoogleCode(env, url.searchParams.get("code")!, B + MCP_CALLBACK, data.verifier);
          const user = await upsertGoogleUser(env, g);
          const client = await oauth.lookupClient(original.clientId).catch(() => null);
          ctx.waitUntil(
            Promise.all([
              user.isNew ? recordEvent(env, "signup", user.id, "via app") : null,
              recordEvent(env, "connect", user.id, client?.clientName || new URL(original.redirectUri).hostname),
            ]),
          );
          const { redirectTo } = await oauth.completeAuthorization({
            request: original,
            userId: user.id,
            metadata: { email: user.email },
            scope: original.scope,
            props: { userId: user.id, email: user.email } satisfies UserProps,
          });
          headers.set("Location", redirectTo);
          // Also sign the browser in to the website.
          headers.append("Set-Cookie", await sessionCookie(env, user.id));
          return new Response(null, { status: 302, headers });
        }

        // ---- Website sign-in ----
        case "GET /login": {
          const verifier = newVerifier();
          const state = crypto.randomUUID();
          const exp = Math.floor(Date.now() / 1000) + 600;
          const next = url.searchParams.get("next") === "app" ? "app" : "account";
          const cookie = await sign(env, `${state}|${verifier}|${exp}|${next}`);
          return new Response(null, {
            status: 302,
            headers: {
              Location: await googleAuthorizeUrl(env, B + WEB_CALLBACK, state, verifier),
              "Set-Cookie": `${LOGIN_COOKIE}=${encodeURIComponent(cookie)}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
            },
          });
        }
        case `GET ${WEB_CALLBACK}`: {
          const raw = readCookie(req, LOGIN_COOKIE);
          const v = raw ? await verify(env, raw) : null;
          const [state, verifier, exp, next] = (v ?? "").split("|");
          if (!v || state !== url.searchParams.get("state") || Number(exp) * 1000 < Date.now()) {
            return message("Sign-in expired", "Start again from the sign-in page.");
          }
          const code = url.searchParams.get("code");
          if (!code) return message("Sign-in cancelled", "You did not finish signing in with Google.");
          const g = await exchangeGoogleCode(env, code, B + WEB_CALLBACK, verifier);
          const user = await upsertGoogleUser(env, g);
          ctx.waitUntil(recordEvent(env, user.isNew ? "signup" : "signin", user.id, "website"));
          const h = new Headers({ Location: next === "app" ? "/app" : "/account" });
          h.append("Set-Cookie", await sessionCookie(env, user.id));
          h.append("Set-Cookie", `${LOGIN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
          return new Response(null, { status: 302, headers: h });
        }
        case "POST /logout":
          return new Response(null, { status: 302, headers: { Location: "/", "Set-Cookie": clearSessionCookie } });
        case "GET /account": {
          const uid = await sessionUserId(env, req);
          const user = uid ? await getUser(env, uid) : null;
          if (!user) return new Response(null, { status: 302, headers: { Location: "/login" } });
          const a = await accountSummary(env, user);
          const flash = url.searchParams.get("upgraded") ? "Thanks! Your plan updates as soon as the payment is confirmed." : undefined;
          return accountPage(user, a.plan, a.used, { billingReady: billingReady(env), flash, keys: await listKeys(env, user.id) });
        }
        case "POST /account/keys": {
          const uid = await sessionUserId(env, req);
          const user = uid ? await getUser(env, uid) : null;
          if (!user) return new Response(null, { status: 302, headers: { Location: "/login" } });
          if (!sameOrigin(req, B)) return message("Not allowed", "Open your account page and try again.", 403);
          const form = await req.formData();
          if (form.get("op") === "revoke") {
            await revokeKey(env, user.id, String(form.get("id") ?? ""));
            return new Response(null, { status: 303, headers: { Location: "/account#keys" } });
          }
          const key = await createKey(env, user.id, String(form.get("name") ?? "").trim() || "Shortcut");
          if (!key) return message("Too many keys", "Delete a key you no longer use, then create a new one.", 400);
          return newKeyPage(key);
        }

        // ---- Billing ----
        case "POST /billing/checkout": {
          const uid = await sessionUserId(env, req);
          const user = uid ? await getUser(env, uid) : null;
          if (!user) return new Response(null, { status: 302, headers: { Location: "/login" } });
          return billingCheckout(env, user, B);
        }
        case "POST /billing/webhook":
          return billingWebhook(req, env);

        // ---- Fetch nodes ----
        case "GET /node/connect": {
          if (!nodeAuthorized(req, env)) return new Response("Unauthorized", { status: 401 });
          const nodeId = (url.searchParams.get("id") || "node").replace(/[^\w.-]/g, "").slice(0, 64) || "node";
          const h = new Headers(req.headers);
          h.set("X-Node-Id", nodeId);
          const stub = env.DISPATCHER.get(env.DISPATCHER.idFromName("global"));
          return stub.fetch(new Request(req.url, { headers: h }));
        }
        case "GET /admin": {
          const uid = await sessionUserId(env, req);
          const user = uid ? await getUser(env, uid) : null;
          const admins = env.ADMIN_EMAILS.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
          if (!user || !admins.includes(user.email.toLowerCase())) return message("Not found", "", 404);
          return adminDashboard(env);
        }
      }
      if (req.method === "POST" && url.pathname === "/node/stt") {
        if (!nodeAuthorized(req, env)) return new Response("Unauthorized", { status: 401 });
        return nodeStt(req, env, url);
      }
      if (req.method === "PUT" && url.pathname.startsWith("/node/upload/")) {
        if (!nodeAuthorized(req, env)) return new Response("Unauthorized", { status: 401 });
        const [, , , jobId, idx] = url.pathname.split("/");
        if (!/^[\w-]{8,64}$/.test(jobId ?? "") || !/^\d{1,4}$/.test(idx ?? "")) return new Response("Bad path", { status: 400 });
        const len = Number(req.headers.get("Content-Length") || 0);
        if (len > 40 * 1024 * 1024) return new Response("Too large", { status: 413 });
        if (!env.STORE) return new Response("Cloud speech-to-text is off", { status: 503 });
        await env.STORE.put(`tmp/${jobId}/${idx}`, req.body, { httpMetadata: { contentType: "text/plain" } });
        return new Response("ok");
      }
      return message("Not found", "This page does not exist.", 404);
    } catch (err) {
      if (err instanceof AuthorizationError) {
        if (err.redirectTo) return Response.redirect(err.redirectTo, 302);
        return message("Could not connect", err.description || "The sign-in link expired or was already used. Start again from your AI app.");
      }
      if (err instanceof CimdFetchError) return message("Could not connect", "This app could not be verified.");
      console.error("request failed", url.pathname, err);
      return message("Something went wrong", "Try again in a minute.", 500);
    }
  },
};

/**
 * True for a form post from Clerk's own pages. Browsers send Sec-Fetch-Site; the Origin header
 * is "null" on our pages because they use Referrer-Policy: no-referrer, so it is only a fallback.
 */
function sameOrigin(req: Request, base: string): boolean {
  const site = req.headers.get("Sec-Fetch-Site");
  if (site) return site === "same-origin";
  return req.headers.get("Origin") === new URL(base).origin;
}

function nodeAuthorized(req: Request, env: Env): boolean {
  const got = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!env.NODE_TOKEN || got.length !== env.NODE_TOKEN.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ env.NODE_TOKEN.charCodeAt(i);
  return diff === 0;
}

async function status(env: Env): Promise<Response> {
  const s = await env.DISPATCHER.get(env.DISPATCHER.idFromName("global")).status();
  const since = Math.floor(Date.now() / 1000) - 3600;
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n, SUM(ok) AS ok, AVG(CASE WHEN ok = 1 AND cache_hit = 0 THEN ms END) AS ms FROM requests WHERE created_at > ?1`)
    .bind(since)
    .first<{ n: number; ok: number; ms: number }>();
  return Response.json({
    ok: s.nodes.length > 0,
    nodesOnline: s.nodes.length,
    lastHour: { requests: r?.n ?? 0, success: r?.n ? Math.round(((r.ok ?? 0) / r.n) * 1000) / 10 : null, avgFreshMs: r?.ms ? Math.round(r.ms) : null },
  });
}

const providers = new Map<string, OAuthProvider<Env>>();

function provider(origin: string): OAuthProvider<Env> {
  let p = providers.get(origin);
  if (!p) {
    p = new OAuthProvider<Env>({
      apiRoute: "/mcp",
      apiHandler: apiHandler as any,
      defaultHandler: defaultHandler as any,
      authorizeEndpoint: "/authorize",
      tokenEndpoint: "/oauth/token",
      clientRegistrationEndpoint: "/oauth/register",
      clientIdMetadataDocumentEnabled: true,
      scopesSupported: ["transcripts", "offline_access"],
      requiredScopes: ["transcripts"],
      resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin], resource_name: "Clerk" } as any,
      // One day: fewer refreshes, because KV allows 1,000 writes a day on the free plan.
      accessTokenTTL: 86400,
      refreshTokenIdleTTL: 90 * 24 * 3600,
    });
    providers.set(origin, p);
  }
  return p;
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    // HTTPS only on the public domain (the zone does not force it).
    const u = new URL(req.url);
    if (u.protocol === "http:" && env.PUBLIC_URL?.startsWith("https://")) {
      u.protocol = "https:";
      return Response.redirect(u.toString(), 301);
    }
    const res = await handle(req, env, ctx);
    if (env.PUBLIC_URL?.startsWith("https://") && !res.headers.has("Strict-Transport-Security") && res.status !== 101) {
      const out = new Response(res.body, res);
      out.headers.set("Strict-Transport-Security", "max-age=31536000");
      return out;
    }
    return res;
  },
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (controller.cron === "17 3 * * *") ctx.waitUntil(cleanup(env));
    if (controller.cron === "*/5 * * * *") ctx.waitUntil(runMonitor(env, Math.floor(controller.scheduledTime / 1000)));
  },
} satisfies ExportedHandler<Env>;

async function handle(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  {
    const blocked = await guard(req, env).catch((e) => {
      console.error("guard failed", e);
      return null;
    });
    if (blocked) return blocked;
    const origin = (env.PUBLIC_URL || new URL(req.url).origin).replace(/\/$/, "");
    return provider(origin).fetch(req, env, ctx);
  }
}
