#!/usr/bin/env node
/**
 * Clerk fetch node. Keeps one outbound WebSocket to the Clerk dispatcher and runs
 * jobs: read video info, download captions or audio, send results back.
 *
 * Env:
 *   CLERK_URL      https://clerk.example.workers.dev
 *   NODE_TOKEN     shared secret (same as the Worker's NODE_TOKEN)
 *   NODE_ID        name shown in the admin page (default: hostname)
 *   NODE_CAPACITY  parallel jobs (default 3)
 *   YTDLP_PROXY, YTDLP_COOKIES, YTDLP_COOKIES_FROM_BROWSER   optional, see README
 *   LOCAL_STT=1    transcribe on this machine's GPU while it is free (scripts/whisper_worker.py);
 *                  otherwise audio goes to the service's Workers AI. LOCAL_STT_MAX_WAITING (default 1).
 */
import { lookup } from "node:dns/promises";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { isIP } from "node:net";
import { config } from "./config.js";
import { listProfile } from "./listing.js";
import { LocalStt } from "./localstt.js";
import { run } from "./run.js";
import { parseSubtitles } from "./vtt.js";
import { downloadAudio, downloadSubtitle, fetchInfo, pickSubtitle, proxyFor, toMeta, type RawInfo } from "./ytdlp.js";

const VERSION = "1.5.0";
/** Job kinds beyond single videos that this node runs. The dispatcher sends a kind only to nodes that list it. */
const FEATURES = ["list"];
const CLERK_URL = (process.env.CLERK_URL || "").replace(/\/$/, "");
const TOKEN = process.env.NODE_TOKEN || "";
const NODE_ID = (process.env.NODE_ID || hostname()).replace(/[^\w.-]/g, "").slice(0, 64);
const CAPACITY = Number(process.env.NODE_CAPACITY || 3);
const PART_SECONDS = 300;
/** Speech-to-text order. Default: this machine first (GPU nodes such as trinity), then Workers AI. */
const STT_ORDER = (process.env.STT_ORDER || (process.env.LOCAL_STT === "1" ? "local,worker" : "worker"))
  .split(",").map((x) => x.trim()).filter((x) => x === "local" || x === "worker");
const localStt = process.env.LOCAL_STT === "1" ? new LocalStt(undefined, undefined, (...a) => log(...a)) : null;

interface Job {
  id: string;
  /** "list": list a profile's videos (list.urls) instead of fetching one video. */
  kind?: "video" | "list";
  list?: { urls: string[]; since: number; limit: number };
  url: string;
  lang?: string;
  mode: "auto" | "captions" | "whisper";
  maxDurationSec: number;
  /** False: the service cannot transcribe audio, so this node must. */
  cloudStt?: boolean;
}

class JobError extends Error {
  duration?: number;
  constructor(public code: string, message: string, public retry = false) {
    super(message);
  }
}

function tooLong(seconds: number, max: number, what = "video"): JobError {
  const e = new JobError("TOO_LONG", `The ${what} is ${Math.round(seconds / 60)} min. Your plan allows up to ${Math.round(max / 60)} min.`);
  e.duration = seconds;
  return e;
}

const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

// ---------- safety ----------
const SUPPORTED = [
  "instagram.com", "youtube.com", "youtu.be", "tiktok.com", "x.com", "twitter.com", "facebook.com", "fb.watch",
  "vimeo.com", "reddit.com", "redd.it", "linkedin.com", "snapchat.com", "pinterest.com",
  "pin.it", "twitch.tv", "dailymotion.com", "soundcloud.com", "podcasts.apple.com", "loom.com",
  "rumble.com", "bilibili.com", "ted.com", "streamable.com", "kick.com", "bsky.app",
];

function privateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v = ip.toLowerCase();
  return v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:127.") || v.startsWith("::ffff:10.") || v.startsWith("::ffff:192.168.");
}

async function checkUrl(raw: string) {
  const u = new URL(raw);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new JobError("BAD_URL", "Only http(s) links.");
  const h = u.hostname.toLowerCase();
  if (!SUPPORTED.some((s) => h === s || h.endsWith(`.${s}`))) throw new JobError("UNSUPPORTED", "This site is not supported.");
  // Sites that go through PROXY_URL are resolved by the proxy (socks5h), not by this machine's DNS.
  if (config.sitesProxy && proxyFor(raw) === config.sitesProxy) return;
  const addrs = await lookup(h, { all: true }).catch(() => []);
  if (addrs.some((a) => privateIp(a.address))) throw new JobError("BAD_URL", "This link points to a private address.");
}

// ---------- errors from yt-dlp ----------
function classify(err: unknown): JobError {
  const msg = (err as Error)?.message ?? String(err);
  if (err instanceof JobError) return err;
  if (/sign in to confirm|not a bot|rate.?limit|429|too many requests/i.test(msg)) return new JobError("LOGIN_REQUIRED", "The platform blocked this request. Try again later.", true);
  if (/login|log in|cookies|private|only available for registered|requires authentication|empty media response/i.test(msg)) return new JobError("LOGIN_REQUIRED", "This post is private or needs a login.");
  if (/unsupported url|no suitable extractor/i.test(msg)) return new JobError("UNSUPPORTED", "That link is not a video this service can read.");
  if (/404|not found|unavailable|removed|does not exist|no video formats|no media found|deleted/i.test(msg)) return new JobError("NOT_FOUND", "The video was not found. It may be deleted or private.");
  if (/timed out|timeout|ETIMEDOUT|ECONNRESET/i.test(msg)) return new JobError("TIMEOUT", "The platform did not respond in time.", true);
  return new JobError("FETCH_FAILED", scrub(msg.split("\n").slice(-2).join(" ")).slice(0, 400), true);
}

/** Remove local file paths and private addresses from messages that go back to users. */
function scrub(s: string): string {
  return s
    .replace(/(?:\/(?:home|tmp|root|var|usr|opt|Users|run)\/|[A-Z]:\\)[^\s'"]*/g, "<path>")
    .replace(/\b(?:10|127|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){1,3}\b/g, "<address>")
    .replace(/Traceback[\s\S]*/, "");
}

// ---------- connection ----------
let ws: WebSocket | null = null;
let backoff = 1000;
const outbox: string[] = [];
let active = 0;

function send(obj: unknown) {
  const s = JSON.stringify(obj);
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(s);
  else outbox.push(s);
}

/** A connection attempt that has not opened in this time is dropped and retried. */
const CONNECT_TIMEOUT_MS = 15_000;
/** No "pong" for this long: the connection is dead even if the socket still looks open. */
const PONG_TIMEOUT_MS = 60_000;

function connect() {
  const wsUrl = CLERK_URL.replace(/^http/, "ws") + `/node/connect?id=${encodeURIComponent(NODE_ID)}`;
  log(`connecting to ${wsUrl}`);
  // Node's WebSocket (undici) accepts extra headers in the second argument.
  const sock = new WebSocket(wsUrl, { headers: { Authorization: `Bearer ${TOKEN}` } } as any);
  ws = sock;
  let ping: NodeJS.Timeout | undefined;
  let lastPong = Date.now();
  // Without this, an attempt whose handshake never completes waits forever: no open, no close,
  // no retry. The service may even list the node as online while it never receives a job.
  const openTimer = setTimeout(() => {
    if (sock.readyState !== WebSocket.OPEN) reconnect("no answer in 15 s");
  }, CONNECT_TIMEOUT_MS);
  sock.addEventListener("open", () => {
    clearTimeout(openTimer);
    log("connected");
    backoff = 1000;
    lastPong = Date.now();
    sock.send(JSON.stringify({ t: "hello", version: VERSION, capacity: CAPACITY, features: FEATURES }));
    while (outbox.length) sock.send(outbox.shift()!);
    ping = setInterval(() => {
      if (Date.now() - lastPong > PONG_TIMEOUT_MS) {
        reconnect("no pong in 60 s");
        return;
      }
      if (sock.readyState === WebSocket.OPEN) sock.send("ping");
    }, 20_000);
  });
  sock.addEventListener("message", (ev) => {
    lastPong = Date.now();
    const data = String(ev.data);
    if (data === "pong") return;
    let msg: any;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (msg.t === "job") void handle(msg.job as Job);
  });
  function reconnect(why: string) {
    clearTimeout(openTimer);
    clearInterval(ping);
    if (ws !== sock) return;
    ws = null;
    try {
      sock.close();
    } catch {
      /* ignore */
    }
    log(`disconnected (${why}); retry in ${backoff} ms`);
    setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, 30_000);
  }
  sock.addEventListener("close", (ev) => reconnect(`close ${ev.code}`));
  sock.addEventListener("error", () => reconnect("error"));
}

// ---------- jobs ----------
async function upload(jobId: string, idx: number, path: string) {
  const b64 = (await readFile(path)).toString("base64");
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${CLERK_URL}/node/upload/${jobId}/${idx}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "text/plain" },
      body: b64,
    }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }) as const);
    if (res.ok) return;
    if (attempt >= 3) throw new JobError("FETCH_FAILED", `Upload failed: HTTP ${res.status}`, true);
    await new Promise((r) => setTimeout(r, 500 * attempt));
  }
}

/** Workers AI Whisper through the service (POST /node/stt), one 5-minute part at a time. */
async function workerStt(parts: { path: string; offset: number }[], lang?: string) {
  const segments: { start: number; end: number; text: string }[] = [];
  let language: string | undefined;
  let engine = "workers-ai";
  for (const part of parts) {
    const body = (await readFile(part.path)).toString("base64");
    const q = lang && /^[a-z]{2,3}/i.test(lang) ? `?lang=${encodeURIComponent(lang.split(/[-_]/)[0])}` : "";
    const res = await fetch(`${CLERK_URL}/node/stt${q}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "text/plain" },
      body,
      signal: AbortSignal.timeout(120_000),
    });
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; language?: string; engine?: string; segments?: { start: number; end: number; text: string }[] };
    if (!res.ok || !j.ok) throw new Error(`HTTP ${res.status}: ${j.error ?? "no answer"}`);
    language ??= j.language ?? undefined;
    engine = j.engine ?? engine;
    for (const s of j.segments ?? []) segments.push({ start: s.start + part.offset, end: s.end + part.offset, text: s.text });
  }
  return { language, segments, engine };
}

async function audioDuration(path: string): Promise<number> {
  try {
    const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path], 30_000);
    return Number(stdout.trim()) || 0;
  } catch {
    return 0;
  }
}

/** List a profile: no download, only yt-dlp's listing and (for undated tabs) per-video info. */
async function handleList(job: Job) {
  const t0 = Date.now();
  const progress = () => send({ t: "progress", id: job.id, msg: "listing" });
  const heartbeat = setInterval(progress, 30_000);
  try {
    const l = job.list;
    if (!l || !Array.isArray(l.urls) || !l.urls.length || l.urls.length > 4) throw new JobError("BAD_URL", "Invalid listing job.");
    const limit = Math.max(1, Math.min(100, Math.floor(Number(l.limit) || 20)));
    const since = Math.max(0, Math.floor(Number(l.since) || 0));
    for (const u of l.urls) await checkUrl(u);
    let result;
    try {
      result = await listProfile(l.urls, since, limit, undefined, progress);
    } catch (e) {
      throw classify(e);
    }
    send({ t: "done", id: job.id, result: { list: result } });
    log(`job ${job.id} list ${result.entries.length} entries (${result.undated} undated) ${Date.now() - t0} ms ${l.urls.join(" ")}`);
  } catch (e) {
    const je = classify(e);
    log(`job ${job.id} list failed ${je.code}: ${je.message}`);
    send({ t: "fail", id: job.id, code: je.code, message: scrub(je.message), retry: je.retry });
  } finally {
    clearInterval(heartbeat);
    active--;
  }
}

async function handle(job: Job) {
  // The dispatcher sends no more than CAPACITY jobs; refuse extra ones in case it does.
  if (active >= CAPACITY) {
    send({ t: "fail", id: job.id, code: "BUSY", message: "This node is full.", retry: true });
    return;
  }
  if (job.kind === "list") {
    active++;
    return handleList(job);
  }
  active++;
  const t0 = Date.now();
  const progress = (msg: string) => send({ t: "progress", id: job.id, msg });
  const dir = await mkdtemp(join(tmpdir(), "clerk-"));
  // Tell the dispatcher the job is alive during long steps (download, GPU queue).
  const heartbeat = setInterval(() => progress("working"), 30_000);
  try {
    await checkUrl(job.url);
    progress("info");
    let info: RawInfo;
    try {
      info = await fetchInfo(job.url);
    } catch (e) {
      throw classify(e);
    }
    if (info._type === "playlist") {
      const first = info.entries?.[0];
      if (!first) throw new JobError("NOT_FOUND", "No video in this post.");
      info = first;
    }
    if (info.is_live) throw new JobError("UNSUPPORTED", "Live streams are not supported.");
    const meta = toMeta(info, job.url);
    if (meta.duration && meta.duration > job.maxDurationSec) {
      throw tooLong(meta.duration, job.maxDurationSec);
    }
    const slimMeta = {
      url: meta.url, id: meta.id, platform: meta.platform, title: meta.title, uploader: meta.uploader,
      uploadDate: meta.uploadDate, duration: meta.duration, language: meta.language,
      description: meta.description?.slice(0, 5000),
    };

    if (job.mode !== "whisper") {
      const choice = pickSubtitle(meta, job.lang);
      if (choice) {
        progress("captions");
        try {
          const segments = parseSubtitles(await downloadSubtitle(info, choice, dir));
          if (segments.length) {
            send({ t: "done", id: job.id, result: { meta: slimMeta, captions: { lang: choice.lang, auto: choice.auto, segments } } });
            log(`job ${job.id} captions ${Date.now() - t0} ms ${job.url}`);
            return;
          }
        } catch (e) {
          log(`captions failed, using audio: ${(e as Error).message.slice(0, 200)}`);
        }
      } else if (job.mode === "captions") {
        throw new JobError("NOT_FOUND", "This video has no captions.");
      }
    }

    // Without cloud speech-to-text this node must transcribe: refuse early if it cannot.
    // Speech-to-text, in STT_ORDER: "local" (this machine's Whisper) and "worker" (Workers AI
    // through the service, for nodes without a GPU). The first step that answers wins.
    const mustLocal = job.cloudStt === false;
    const canWorker = STT_ORDER.includes("worker");
    if (mustLocal && !localStt?.isReady() && !canWorker) {
      throw new JobError("STT_UNAVAILABLE", "Speech-to-text is not available right now. Try again in a few minutes.", true);
    }
    progress("audio");
    let parts: { path: string; offset: number }[];
    try {
      ({ parts } = await downloadAudio(info, dir, PART_SECONDS, job.maxDurationSec));
    } catch (e) {
      throw classify(e);
    }
    const total = meta.duration || (await audioDuration(join(dir, "audio.mp3")));
    if (total && total > job.maxDurationSec) throw tooLong(total, job.maxDurationSec, "audio");
    const outMeta = { ...slimMeta, duration: slimMeta.duration ?? (total || undefined) };
    const failures: string[] = [];
    for (let i = 0; i < STT_ORDER.length; i++) {
      const step = STT_ORDER[i];
      const last = i === STT_ORDER.length - 1 && mustLocal;
      try {
        if (step === "local" && localStt && (last ? localStt.isReady() : localStt.accepts())) {
          progress("transcribe-local");
          const stt = await localStt.transcribe(join(dir, "audio.mp3"), total || 60, job.lang);
          send({ t: "done", id: job.id, result: { meta: outMeta, stt: { language: stt.language, segments: stt.segments, engine: localStt.info } } });
          log(`job ${job.id} local-stt ${Date.now() - t0} ms ${job.url}`);
          return;
        }
        if (step === "worker") {
          progress("transcribe-worker");
          const stt = await workerStt(parts, job.lang);
          send({ t: "done", id: job.id, result: { meta: outMeta, stt: { language: stt.language, segments: stt.segments, engine: stt.engine } } });
          log(`job ${job.id} worker-stt ${Date.now() - t0} ms ${job.url}`);
          return;
        }
      } catch (e) {
        failures.push(`${step}: ${(e as Error).message.slice(0, 160)}`);
        log(`stt step ${step} failed: ${(e as Error).message.slice(0, 200)}`);
      }
    }
    if (mustLocal) {
      throw failures.length
        ? new JobError("STT_FAILED", "Speech-to-text failed. Try again in a few minutes.", true)
        : new JobError("STT_UNAVAILABLE", "Speech-to-text is not available right now. Try again in a few minutes.", true);
    }
    progress("upload");
    await Promise.all(parts.map((p, i) => upload(job.id, i, p.path)));
    const partsOut = parts.map((p, i) => ({
      idx: i,
      offset: p.offset,
      duration: total ? Math.max(0, Math.min(PART_SECONDS, total - p.offset)) : PART_SECONDS,
    }));
    send({ t: "done", id: job.id, result: { meta: { ...slimMeta, duration: slimMeta.duration ?? (total || undefined) }, audio: { parts: partsOut } } });
    log(`job ${job.id} audio(${parts.length}) ${Date.now() - t0} ms ${job.url}`);
  } catch (e) {
    const je = classify(e);
    log(`job ${job.id} failed ${je.code}: ${je.message}`);
    send({ t: "fail", id: job.id, code: je.code, message: scrub(je.message), retry: je.retry, duration: je.duration });
  } finally {
    clearInterval(heartbeat);
    active--;
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// ---------- yt-dlp self-update ----------
async function updateYtdlp() {
  const cmd = process.env.YTDLP_UPDATE_CMD ?? "uv tool upgrade yt-dlp";
  if (!cmd) return;
  const [bin, ...args] = cmd.split(" ");
  try {
    const { stdout } = await run(bin, args, 120_000);
    log(`yt-dlp update: ${stdout.trim().split("\n").pop() ?? "ok"}`);
  } catch (e) {
    log(`yt-dlp update skipped: ${(e as Error).message.slice(0, 200)}`);
  }
}

if (!CLERK_URL || !TOKEN) {
  console.error("Set CLERK_URL and NODE_TOKEN.");
  process.exit(2);
}
log(`clerk fetch node ${VERSION} id=${NODE_ID} capacity=${CAPACITY} proxy=${config.proxy ? "yes" : "no"} site-proxy=${config.sitesProxy ? config.proxySites.join("+") || "none" : "none"} local-stt=${localStt ? "on" : "off"} stt-order=${STT_ORDER.join(">")}`);
localStt?.start();
await updateYtdlp();
setInterval(updateYtdlp, 24 * 3600 * 1000);
connect();
process.on("SIGTERM", () => {
  log(`stopping (${active} active jobs)`);
  localStt?.stop();
  process.exit(0);
});
