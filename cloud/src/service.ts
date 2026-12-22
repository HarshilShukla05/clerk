import { enabled, linkFor, privateTranscript } from "./discomp";
import { canonicalId, ClerkError, isSupportedHost, normalizeUrl, sha256Hex, SUPPORTED_SITES } from "./canonical";
import { addUsage, accountSummary, getUser, logRequest } from "./db";
import type { Env } from "./env";
import { segmentsToText } from "./format";
import { transcribeParts } from "./stt";
import type { FetchJob, Transcript } from "./types";

export interface GetOptions {
  lang?: string;
  mode?: "auto" | "captions" | "whisper";
  /** Batches check the per-minute limit once for the whole batch, not for each video. */
  skipRateLimit?: boolean;
}

export interface GetResult {
  transcript: Transcript;
  cacheHit: boolean;
  /** The shared cache key, when the transcript is in the shared cache. */
  key?: string;
  /** From the user's own machine: not in the shared cache. */
  private?: boolean;
}

export function cacheKey(id: string, opts: GetOptions) {
  return sha256Hex(`${id}|${opts.lang ?? ""}|${opts.mode ?? "auto"}`);
}

export async function readCached(env: Env, key: string): Promise<Transcript | null> {
  const row = await env.DB.prepare(`SELECT body FROM transcript_bodies WHERE key = ?1`).bind(key).first<{ body: string }>();
  if (!row) return null;
  const cached = JSON.parse(row.body) as Transcript;
  // Treat historical empty results as misses even before the D1 cleanup.
  return typeof cached?.text === "string" && cached.text.trim() ? cached : null;
}

/** The service transcribes audio itself only with R2 (for audio parts) and Workers AI. */
export function cloudSttAvailable(env: Env): boolean {
  return !!env.STORE && !!env.AI && env.CLOUD_STT !== "0";
}

// A reset can break an in-flight RPC. Only repeat the fetch, before any
// usage or cache writes. A fresh job id isolates late results and R2 parts.
export async function dispatch(env: Env, job: FetchJob) {
  const id = env.DISPATCHER.idFromName("global");
  for (let attempt = 0; ; attempt++) {
    try {
      return await env.DISPATCHER.get(id).dispatch(job);
    } catch (error) {
      const failure = error as { overloaded?: boolean; retryable?: boolean; message?: string };
      if (failure?.overloaded) throw new ClerkError("BUSY", "Clerk is busy. Try again in a minute.");
      if (!failure?.retryable && !failure?.message?.includes("Durable Object reset because its code was updated")) throw error;
      if (attempt > 0) throw new ClerkError("DISPATCH_INTERRUPTED", "Clerk lost its connection. Try again in a minute. Your quota hasn’t changed.");
      console.warn("Dispatcher connection interrupted, retrying once");
      await new Promise(resolve => setTimeout(resolve, 1500 + Math.random() * 500));
      job = { ...job, id: crypto.randomUUID() };
    }
  }
}

/**
 * The one entry point for a transcript: checks the link, the user's plan and
 * the shared cache, then runs a fetch job and speech-to-text when needed.
 */
export async function getTranscript(
  env: Env,
  ctx: ExecutionContext,
  userId: string,
  rawUrl: string,
  opts: GetOptions = {},
): Promise<GetResult> {
  const t0 = Date.now();
  let key: string | undefined;
  let nodeId: string | undefined;
  let privateRequest = false;
  try {
    const url = normalizeUrl(rawUrl);
    if (!isSupportedHost(url.hostname)) {
      throw new ClerkError("UNSUPPORTED", `This site is not supported yet. Supported: ${SUPPORTED_SITES.join(", ")}.`);
    }
    if (env.USER_RATE && !opts.skipRateLimit) {
      const { success } = await env.USER_RATE.limit({ key: userId });
      if (!success) throw new ClerkError("RATE_LIMITED", "Too many requests. Wait a minute and try again.");
    }
    const user = await getUser(env, userId);
    if (!user) throw new ClerkError("NOT_SIGNED_IN", "Your account was not found. Reconnect the connector.");
    ctx.waitUntil(env.DB.prepare(`UPDATE users SET last_seen_at = ?1 WHERE id = ?2`).bind(Math.floor(Date.now() / 1000), userId).run().catch(() => {}));
    const cid = canonicalId(url);
    key = await cacheKey(cid, opts);
    const acct = await accountSummary(env, user);
    // "Your machine" users: the shared cache first (instant, free, reveals nothing about them),
    // then their own machine, then the shared service as a counted fallback.
    if (enabled(env, user) && (!opts.mode || opts.mode === "auto") && (await linkFor(env, user))) {
      const shared = await readCached(env, key);
      if (shared) {
        ctx.waitUntil(
          Promise.all([
            env.DB.prepare(`UPDATE transcripts SET hits = hits + 1 WHERE key = ?1`).bind(key).run(),
            logRequest(env, { userId, url: "[private]", key, cacheHit: true, ok: true, ms: Date.now() - t0, nodeId: "own" }),
          ]),
        );
        return { transcript: shared, cacheHit: true, key };
      }
      privateRequest = true;
      if (url.username || url.password || url.port) throw new ClerkError("BAD_URL", "Use a public video link.");
      try {
        const own = await privateTranscript(env, user, key, url, opts.lang, acct.plan.maxDurationSec);
        if (own) {
          ctx.waitUntil(
            logRequest(env, { userId, url: "[private]", key: undefined, cacheHit: own.cacheHit, ok: true, ms: Date.now() - t0, nodeId: "own" }).catch(() => {}),
          );
          return { ...own, private: true };
        }
        privateRequest = false;
      } catch (error) {
        if (error instanceof ClerkError) throw error;
        throw new ClerkError("FETCH_FAILED", "Cannot verify the private job result. Check your Discomp connection and try again.");
      }
    }
    if (acct.left <= 0) {
      throw new ClerkError(
        "QUOTA",
        `You used all ${acct.plan.monthlyTranscripts} transcripts of the ${acct.plan.name} plan this month.` +
          (enabled(env, user) ? " Run Clerk on your Linux computer with no monthly cap: clerk.discomp.cloud/own" :
           acct.plan.id === "free" ? ` Upgrade at ${publicUrl(env)}/account` : " The limit resets on the 1st (UTC)."),
      );
    }

    const cached = await readCached(env, key);
    if (cached) {
      ctx.waitUntil(
        Promise.all([
          addUsage(env, userId, 0),
          env.DB.prepare(`UPDATE transcripts SET hits = hits + 1 WHERE key = ?1`).bind(key).run(),
          logRequest(env, { userId, url: url.toString(), key, cacheHit: true, ok: true, ms: Date.now() - t0 }),
        ]),
      );
      return { transcript: cached, cacheHit: true, key };
    }

    // Sites the fetch nodes cannot reach right now (e.g. TikTok is blocked where the node runs).
    // A clear answer at once is better than a 2-minute timeout. Set with the UNAVAILABLE_SITES var.
    const off = (env.UNAVAILABLE_SITES ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    if (off.some((d) => url.hostname === d || url.hostname.endsWith(`.${d}`))) {
      throw new ClerkError("UNSUPPORTED", `Links from ${url.hostname.replace(/^www\./, "")} are not available yet: our server cannot reach that site right now. We are fixing it.`);
    }

    // A link we already know is too long for this plan is refused without a fetch.
    const durKey = await sha256Hex(cid);
    const now = Math.floor(Date.now() / 1000);
    const knownDur = Number(
      (await env.DB.prepare(`SELECT seconds FROM durations WHERE id = ?1 AND expires_at > ?2`).bind(durKey, now).first<{ seconds: number }>())?.seconds,
    );
    if (knownDur > acct.plan.maxDurationSec) throw tooLongError(knownDur, acct.plan.maxDurationSec, acct.plan.id);

    const job: FetchJob = {
      id: crypto.randomUUID(),
      url: url.toString(),
      lang: opts.lang,
      mode: opts.mode ?? "auto",
      maxDurationSec: acct.plan.maxDurationSec,
      mergeKey: `${key}|${acct.plan.maxDurationSec}`,
      cloudStt: cloudSttAvailable(env),
    };
    const out = await dispatch(env, job);
    nodeId = out.nodeId;
    if (!out.ok) {
      if (out.code === "TOO_LONG" && out.duration) {
        ctx.waitUntil(
          env.DB.prepare(`INSERT OR REPLACE INTO durations (id, seconds, expires_at) VALUES (?1, ?2, ?3)`)
            .bind(durKey, Math.round(out.duration), now + 6 * 3600)
            .run(),
        );
        throw tooLongError(out.duration, acct.plan.maxDurationSec, acct.plan.id);
      }
      const code = (out.code as ClerkError["code"]) || "FETCH_FAILED";
      throw new ClerkError(code, out.message);
    }

    const r = out.result;
    let transcript: Transcript;
    if (r.captions && r.captions.segments.length) {
      transcript = {
        ...r.meta,
        source: r.captions.auto ? "auto-captions" : "captions",
        transcriptLang: r.captions.lang.replace(/-orig$/, ""),
        segments: r.captions.segments,
        text: segmentsToText(r.captions.segments),
        fetchedAt: new Date().toISOString(),
      };
    } else if (r.stt) {
      const segments = (r.stt.segments || [])
        .filter((x) => typeof x?.text === "string" && Number.isFinite(x.start) && Number.isFinite(x.end))
        .map((x) => ({ start: x.start, end: x.end, text: x.text.slice(0, 5000) }));
      transcript = {
        ...r.meta,
        source: "whisper",
        transcriptLang: r.stt.language,
        segments,
        text: segmentsToText(segments),
        fetchedAt: new Date().toISOString(),
      };
    } else if (r.audio && r.audio.parts.length && cloudSttAvailable(env)) {
      const ranAs = out.jobId ?? job.id;
      const stt = await transcribeParts(env, ranAs, r.audio.parts, opts.lang);
      // A shared result is read by several requests: the tmp/ lifecycle rule removes it later.
      if (!out.shared) ctx.waitUntil(env.STORE!.delete(r.audio.parts.map((p) => `tmp/${ranAs}/${p.idx}`)));
      transcript = {
        ...r.meta,
        duration: r.meta.duration ?? r.audio.parts.reduce((a, p) => a + p.duration, 0),
        source: "whisper",
        transcriptLang: stt.language,
        segments: stt.segments,
        text: segmentsToText(stt.segments),
        fetchedAt: new Date().toISOString(),
      };
    } else {
      throw new ClerkError("NO_SPEECH", "The video has no captions and no audio track.");
    }

    // Use the normal failure path for every caller, including search and the Shortcut.
    if (!transcript.text.trim()) {
      throw new ClerkError("NO_SPEECH", "No words found in this video. Music can obscure the vocals. Your monthly limit hasn’t changed.");
    }
    const k = key;
    ctx.waitUntil(
      Promise.all([
        env.DB.batch([
          env.DB.prepare(`INSERT OR REPLACE INTO transcript_bodies (key, body) VALUES (?1, ?2)`).bind(k, JSON.stringify(transcript)),
          env.DB.prepare(
            `INSERT OR REPLACE INTO transcripts (key, url, platform, title, duration, source, lang, chars, created_at, hits)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0)`,
          ).bind(k, transcript.url, transcript.platform, transcript.title?.slice(0, 300) ?? null, transcript.duration ?? null,
            transcript.source, transcript.transcriptLang ?? null, transcript.text.length, Math.floor(Date.now() / 1000)),
        ]),
        addUsage(env, userId, transcript.source === "whisper" ? (transcript.duration ?? 0) : 0),
        logRequest(env, { userId, url: url.toString(), key: k, cacheHit: false, ok: true, ms: Date.now() - t0, nodeId }),
      ]),
    );
    return { transcript, cacheHit: false, key: k };
  } catch (err) {
    const e = err instanceof ClerkError ? err : new ClerkError("INTERNAL", (err as Error)?.message ?? String(err));
    if (!(err instanceof ClerkError)) console.error("getTranscript internal error", err);
    ctx.waitUntil(
      logRequest(env, { userId, url: privateRequest ? "[private]" : rawUrl, key: privateRequest ? undefined : key, cacheHit: false, ok: false, errorCode: e.code, ms: Date.now() - t0, nodeId }).catch(() => {}),
    );
    throw e;
  }
}

function tooLongError(seconds: number, max: number, plan: string): ClerkError {
  return new ClerkError(
    "TOO_LONG",
    `The video is ${Math.round(seconds / 60)} min. Your plan allows up to ${Math.round(max / 60)} min.` +
      (plan === "free" ? " Pro allows up to 3 hours." : ""),
  );
}

export function publicUrl(env: Env): string {
  return (env.PUBLIC_URL || "").replace(/\/$/, "");
}
