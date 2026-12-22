import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { config } from "./config.js";
import { run } from "./run.js";
import type { VideoMeta } from "./types.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RawInfo = Record<string, any>;

/**
 * Only the extractors of the supported sites. This turns off the "generic" extractor, so a
 * post that links to another address (for example a router on the node's home network)
 * cannot make yt-dlp fetch it. Override with YTDLP_EXTRACTORS (comma-separated, regexes allowed).
 * yt-dlp matches these against LOWERCASE extractor names (e.g. "apple:podcasts").
 * scripts/check_extractors.py checks that every supported site has a matching extractor.
 */
export const EXTRACTORS =
  process.env.YTDLP_EXTRACTORS ||
  "instagram.*,youtube.*,tiktok.*,twitter.*,facebook.*,vimeo.*,reddit.*,linkedin.*,snapchat.*,pinterest.*," +
    "twitch.*,dailymotion.*,soundcloud.*,apple:podcasts,loom.*,rumble.*,bilibili.*,ted.*,streamable.*,kick:.*,bluesky.*";

/** Largest audio download, in bytes (yt-dlp --max-filesize). */
const MAX_DOWNLOAD = process.env.YTDLP_MAX_FILESIZE || "600M";

/** The proxy for this link: PROXY_URL for PROXY_SITES, else YTDLP_PROXY (if any). */
export function proxyFor(url: string): string {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    /* not a URL */
  }
  if (config.sitesProxy && config.proxySites.some((d) => host === d || host.endsWith(`.${d}`))) return config.sitesProxy;
  return config.proxy;
}

/** Options for every yt-dlp call: no config files, only the allowed extractors, the node's cookies and proxy. */
export function commonArgs(url = ""): string[] {
  // --ignore-config: no config file on the machine can add options (for example --exec).
  const a = ["--ignore-config", "--no-warnings", "--no-progress", "--use-extractors", EXTRACTORS];
  if (config.cookiesFile) a.push("--cookies", config.cookiesFile);
  if (config.cookiesFromBrowser) a.push("--cookies-from-browser", config.cookiesFromBrowser);
  const proxy = proxyFor(url);
  if (proxy) a.push("--proxy", proxy);
  return a;
}

function baseArgs(url = ""): string[] {
  return [...commonArgs(url), "--no-playlist"];
}

export async function fetchInfo(url: string): Promise<RawInfo> {
  try {
    const { stdout } = await run(config.ytdlp, [...baseArgs(url), "-J", url], 120_000);
    return JSON.parse(stdout);
  } catch (err) {
    const msg = (err as Error).message;
    if (/login|log in|cookies|rate-limit|private|empty media response/i.test(msg)) {
      throw new Error(
        `${msg}\n\nHint: this platform wants a logged-in session. Set YTDLP_COOKIES_FROM_BROWSER=chrome ` +
          `(or firefox/safari/edge), or YTDLP_COOKIES=/path/to/cookies.txt, in the MCP server env.`,
      );
    }
    throw err;
  }
}

const isLang = (k: string) => k !== "live_chat" && k !== "rechat";

export function toMeta(info: RawInfo, url: string): VideoMeta {
  return {
    url: info.webpage_url || url,
    id: String(info.id ?? ""),
    platform: String(info.extractor_key || info.extractor || "unknown"),
    title: String(info.title || info.fulltitle || ""),
    uploader: info.uploader || info.channel || info.uploader_id || undefined,
    uploadDate: info.upload_date || undefined,
    duration: typeof info.duration === "number" ? info.duration : undefined,
    description: info.description || undefined,
    language: info.language || undefined,
    viewCount: info.view_count ?? undefined,
    likeCount: info.like_count ?? undefined,
    thumbnail: info.thumbnail || undefined,
    captionLangs: Object.keys(info.subtitles || {}).filter(isLang),
    autoCaptionLangs: Object.keys(info.automatic_captions || {}).filter(isLang),
  };
}

export interface SubChoice {
  lang: string;
  auto: boolean;
}

/**
 * Pick a caption track. With no `want`, prefer the video's own language so we
 * do not return a machine translation.
 */
export function pickSubtitle(meta: VideoMeta, want?: string): SubChoice | null {
  const manual = meta.captionLangs;
  const auto = meta.autoCaptionLangs;
  const prefs = want ? [want] : ([meta.language, "en"].filter(Boolean) as string[]);
  const base = (k: string) => k.split(/[-_]/)[0].toLowerCase();

  for (const p of prefs) {
    const m = manual.find((k) => k === p) ?? manual.find((k) => base(k) === base(p));
    if (m) return { lang: m, auto: false };
  }
  if (!want) {
    const orig = auto.find((k) => k.endsWith("-orig"));
    if (orig) return { lang: orig, auto: true };
  }
  for (const p of prefs) {
    const a =
      auto.find((k) => k === `${p}-orig`) ??
      auto.find((k) => k === p) ??
      auto.find((k) => base(k) === base(p));
    if (a) return { lang: a, auto: true };
  }
  if (!want && manual.length) return { lang: manual[0], auto: false };
  return null;
}

async function saveInfo(info: RawInfo, dir: string): Promise<string> {
  const p = join(dir, "info.json");
  await writeFile(p, JSON.stringify(info));
  return p;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Download one caption track. Returns the raw subtitle text. */
export async function downloadSubtitle(info: RawInfo, choice: SubChoice, dir: string): Promise<string> {
  const infoPath = await saveInfo(info, dir);
  await run(config.ytdlp, [
    ...baseArgs(info.webpage_url || info.original_url || ""),
    "--load-info-json",
    infoPath,
    "--skip-download",
    choice.auto ? "--write-auto-subs" : "--write-subs",
    "--sub-langs",
    `^${escapeRe(choice.lang)}$`,
    "--sub-format",
    "vtt/srt/best",
    "--convert-subs",
    "vtt",
    "-o",
    join(dir, "sub.%(ext)s"),
  ]);
  const files = (await readdir(dir)).filter((f) => f.startsWith("sub.") && /\.(vtt|srt)$/.test(f));
  if (!files.length) throw new Error(`No caption file came back for language ${choice.lang}.`);
  return readFile(join(dir, files[0]), "utf8");
}

/**
 * Download the audio track and convert it to small mono MP3 files (16 kHz, 32 kbps).
 * Long audio is split into 20-minute parts so each part stays under API upload limits.
 */
export async function downloadAudio(
  info: RawInfo,
  dir: string,
  partSeconds = 1200,
  maxSeconds = 0,
): Promise<{ parts: { path: string; offset: number }[] }> {
  const infoPath = await saveInfo(info, dir);
  await run(config.ytdlp, [
    ...baseArgs(info.webpage_url || info.original_url || ""),
    "--load-info-json",
    infoPath,
    "--max-filesize",
    MAX_DOWNLOAD,
    "-f",
    "bestaudio/best",
    "-o",
    join(dir, "src.%(ext)s"),
  ]);
  const src = (await readdir(dir)).find((f) => f.startsWith("src.") && !f.endsWith(".part"));
  if (!src) throw new Error("Audio download produced no file. It may be larger than the size limit.");
  const srcPath = join(dir, src);

  const mp3 = join(dir, "audio.mp3");
  // -t: never convert more audio than the plan allows, even when the site reports no duration.
  const enc = ["-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", ...(maxSeconds > 0 ? ["-t", String(maxSeconds + 1)] : [])];
  await run(config.ffmpeg, ["-y", "-loglevel", "error", "-i", srcPath, ...enc, mp3]);

  const LIMIT = 24 * 1024 * 1024;
  const dur = typeof info.duration === "number" ? info.duration : 0;
  if ((await stat(mp3)).size <= LIMIT && (!dur || dur <= partSeconds * 1.25)) return { parts: [{ path: mp3, offset: 0 }] };

  const PART = partSeconds;
  await run(config.ffmpeg, [
    "-y", "-loglevel", "error", "-i", mp3,
    "-f", "segment", "-segment_time", String(PART), "-c", "copy",
    join(dir, "part%03d.mp3"),
  ]);
  const parts = (await readdir(dir)).filter((f) => /^part\d{3}\.mp3$/.test(f)).sort();
  return { parts: parts.map((f, i) => ({ path: join(dir, f), offset: i * PART })) };
}
