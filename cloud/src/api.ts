import { userForKey } from "./apikeys";
import { batchJson, createBatch, formatBatch, readBatch } from "./batches";
import { ClerkError } from "./canonical";
import { accountSummary, getUser } from "./db";
import type { Env } from "./env";
import { getTranscript, publicUrl } from "./service";
import { sessionUserId } from "./session";

/**
 * The first link in shared text. Apps share things like
 * "Check out this reel! https://www.instagram.com/reel/abc/?igsh=x" or just the URL.
 */
export function extractUrl(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.trim().slice(0, 4000);
  const m = s.match(/https?:\/\/[^\s<>"'`]+/i) ?? s.match(/\b(?:[a-z0-9-]+\.)+(?:com|be|it|tv|net|app|watch)\/[^\s<>"'`]+/i);
  if (!m) return null;
  return m[0].replace(/[)\].,!?;:'"]+$/, "");
}

const STATUS: Record<string, number> = {
  BAD_URL: 400, UNSUPPORTED: 400, NOT_SIGNED_IN: 401, QUOTA: 429, RATE_LIMITED: 429, TOO_LONG: 413,
  LOGIN_REQUIRED: 422, NOT_FOUND: 404, NO_SPEECH: 422, NO_NODES: 503, BUSY: 503, STT_UNAVAILABLE: 503,
  TIMEOUT: 504, FETCH_FAILED: 502, STT_FAILED: 502, DISPATCH_INTERRUPTED: 503, INTERNAL: 500,
};

/** The caller's user id: an API key (Bearer clk_…), or the website session for Clerk's own app. */
async function caller(req: Request, env: Env, ctx: ExecutionContext): Promise<string | null> {
  const auth = req.headers.get("Authorization") || "";
  const m = auth.match(/^Bearer\s+(\S+)$/i);
  if (m) return userForKey(env, ctx, m[1]);
  // Cookie sessions only for same-origin calls from /app: other sites cannot send this header
  // without a CORS preflight, and Clerk answers no preflight.
  if (req.headers.get("X-Clerk-App") !== "1") return null;
  const origin = req.headers.get("Origin");
  if (origin && origin !== new URL(req.url).origin && origin !== env.PUBLIC_URL) return null;
  return sessionUserId(env, req);
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  const type = (req.headers.get("Content-Type") || "").toLowerCase();
  const raw = (await req.text()).slice(0, 8000);
  if (type.includes("json")) {
    try {
      const j = JSON.parse(raw);
      return j && typeof j === "object" ? (j as Record<string, unknown>) : { url: String(j) };
    } catch {
      return { url: raw };
    }
  }
  if (type.includes("x-www-form-urlencoded")) {
    const form = Object.fromEntries(new URLSearchParams(raw));
    return form.url || form.text || form.title ? form : { url: raw };
  }
  return { url: raw };
}

const noStore = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export async function handleApi(req: Request, env: Env, ctx: ExecutionContext, path: string): Promise<Response | null> {
  if (!path.startsWith("/api/")) return null;
  const url = new URL(req.url);
  const asText = url.searchParams.get("format") === "text";
  const fail = (code: string, message: string) =>
    asText
      ? new Response(`Clerk could not get this video: ${message}`, { status: STATUS[code] ?? 400, headers: { ...noStore, "Content-Type": "text/plain; charset=utf-8" } })
      : Response.json({ ok: false, code, message }, { status: STATUS[code] ?? 400, headers: noStore });

  if (req.method === "OPTIONS") return new Response(null, { status: 405, headers: noStore });
  const userId = await caller(req, env, ctx);
  if (!userId)
    return fail(
      "NOT_SIGNED_IN",
      req.headers.get("X-Clerk-App") === "1"
        ? "Sign in to Clerk first, then tap Get transcript."
        : `Missing or wrong API key. Create one at ${publicUrl(env)}/account.`,
    );

  if (path === "/api/me" && req.method === "GET") {
    const user = await getUser(env, userId);
    if (!user) return fail("NOT_SIGNED_IN", "Account not found.");
    const a = await accountSummary(env, user);
    return Response.json({ ok: true, email: user.email, plan: a.plan.id, used: a.used, left: a.left, limit: a.plan.monthlyTranscripts }, { headers: noStore });
  }

  if (path === "/api/transcript" && req.method === "POST") {
    const body = await readBody(req);
    const link = extractUrl(body.url) ?? extractUrl(body.text) ?? extractUrl(body.title);
    if (!link) return fail("BAD_URL", "No video link found in what was shared.");
    const lang = typeof body.lang === "string" && /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(body.lang) ? body.lang : undefined;
    try {
      const { transcript: t, cacheHit } = await getTranscript(env, ctx, userId, link, { lang });
      if (asText) {
        return new Response(t.text, { headers: { ...noStore, "Content-Type": "text/plain; charset=utf-8" } });
      }
      return Response.json(
        {
          ok: true,
          url: t.url,
          title: t.title,
          uploader: t.uploader ?? null,
          platform: t.platform,
          duration: t.duration ?? null,
          source: t.source,
          language: t.transcriptLang ?? null,
          cached: cacheHit,
          text: t.text,
          ...(body.include_segments === true ? { segments: t.segments } : {}),
        },
        { headers: noStore },
      );
    } catch (err) {
      const e = err instanceof ClerkError ? err : new ClerkError("INTERNAL", "Something went wrong. Try again.");
      return fail(e.code, e.code === "INTERNAL" ? "Something went wrong. Try again." : e.message);
    }
  }
  if (path === "/api/batches" && req.method === "POST") {
    const body = await readBody(req);
    try {
      const urls = Array.isArray(body.urls) ? body.urls.filter((u): u is string => typeof u === "string") : undefined;
      const b = await createBatch(env, userId, {
        url: urls?.length ? undefined : (extractUrl(body.url) ?? undefined),
        urls,
        days: typeof body.days === "number" ? body.days : undefined,
        maxVideos: typeof body.max_videos === "number" ? body.max_videos : undefined,
        lang: typeof body.lang === "string" ? body.lang : undefined,
      });
      const r = await readBatch(env, userId, b.id);
      return Response.json({ ok: true, ...(await batchJson(env, r.batch, r.items)) }, { status: 202, headers: noStore });
    } catch (err) {
      const e = err instanceof ClerkError ? err : new ClerkError("INTERNAL", "Something went wrong. Try again.");
      if (e.code === "INTERNAL") console.error("batch create", err);
      return fail(e.code, e.code === "INTERNAL" ? "Something went wrong. Try again." : e.message);
    }
  }

  const bm = path.match(/^\/api\/batches\/([0-9a-f-]{36})$/i);
  if (bm && req.method === "GET") {
    try {
      const r = await readBatch(env, userId, bm[1]);
      if (asText) {
        const text = await formatBatch(env, r.batch, r.items, { maxChars: 1_000_000 });
        return new Response(text, { headers: { ...noStore, "Content-Type": "text/plain; charset=utf-8" } });
      }
      const num = (k: string) => (url.searchParams.has(k) ? Number(url.searchParams.get(k)) : undefined);
      return Response.json({ ok: true, ...(await batchJson(env, r.batch, r.items, { start: num("start"), limit: num("limit") })) }, { headers: noStore });
    } catch (err) {
      const e = err instanceof ClerkError ? err : new ClerkError("INTERNAL", "Something went wrong. Try again.");
      return fail(e.code, e.code === "INTERNAL" ? "Something went wrong. Try again." : e.message);
    }
  }
  return fail("BAD_URL", "Unknown API path.");
}
