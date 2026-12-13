import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config } from "./config.js";
import { transcriptViaGithub } from "./github.js";
import { transcribeParts } from "./stt.js";
import type { Transcript, VideoMeta } from "./types.js";
import { parseSubtitles, segmentsToText } from "./vtt.js";
import { downloadAudio, downloadSubtitle, fetchInfo, pickSubtitle, toMeta } from "./ytdlp.js";

export interface TranscriptOptions {
  /** Language code, e.g. "en", "hi", "es". Default: the video's own language. */
  lang?: string;
  /** "captions" = only use platform captions. "whisper" = always transcribe the audio. Default: captions, then whisper. */
  mode?: "auto" | "captions" | "whisper";
  /** Ignore the cache. */
  refresh?: boolean;
  onProgress?: (msg: string) => void;
}

const TRACKING = /^(utm_|igsh|igshid|si$|feature$|fbclid|ref$|ref_src|share_|_r$|is_from_webapp|sender_device)/i;

/** Remove share-tracking params so the same reel hits the same cache entry. */
export function normalizeUrl(input: string): string {
  const raw = input.trim().replace(/^<|>$/g, "");
  try {
    const u = new URL(raw);
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.hash = "";
    return u.toString();
  } catch {
    throw new Error(`Not a valid URL: ${input}`);
  }
}

function cachePath(url: string, opts: TranscriptOptions): string {
  const key = createHash("sha1").update(`${url}|${opts.lang ?? ""}|${opts.mode ?? "auto"}`).digest("hex");
  return join(config.cacheDir, `${key}.json`);
}

export async function getMetadata(url: string): Promise<VideoMeta> {
  const clean = normalizeUrl(url);
  return toMeta(await fetchInfo(clean), clean);
}

export async function getTranscript(url: string, opts: TranscriptOptions = {}): Promise<Transcript> {
  const clean = normalizeUrl(url);
  const cp = cachePath(clean, opts);
  if (!opts.refresh) {
    try {
      return JSON.parse(await readFile(cp, "utf8"));
    } catch {
      /* cache miss */
    }
  }

  const log = opts.onProgress ?? (() => {});

  if (config.backend === "github") {
    const t = await transcriptViaGithub(clean, { lang: opts.lang, mode: opts.mode, refresh: opts.refresh }, log);
    await mkdir(config.cacheDir, { recursive: true });
    await writeFile(cp, JSON.stringify(t));
    return t;
  }

  log("Reading video info");
  const info = await fetchInfo(clean);
  const meta = toMeta(info, clean);
  const dir = await mkdtemp(join(tmpdir(), "reel-"));

  try {
    let result: Transcript | null = null;
    const mode = opts.mode ?? "auto";

    if (mode !== "whisper") {
      const choice = pickSubtitle(meta, opts.lang);
      if (choice) {
        log(`Downloading ${choice.auto ? "auto-" : ""}captions (${choice.lang})`);
        const segments = parseSubtitles(await downloadSubtitle(info, choice, dir));
        if (segments.length) {
          result = {
            ...meta,
            source: choice.auto ? "auto-captions" : "captions",
            transcriptLang: choice.lang.replace(/-orig$/, ""),
            segments,
            text: segmentsToText(segments),
            fetchedAt: new Date().toISOString(),
          };
        }
      } else if (mode === "captions") {
        throw new Error(
          `No captions for this video${opts.lang ? ` in "${opts.lang}"` : ""}. ` +
            `Available: ${[...meta.captionLangs, ...meta.autoCaptionLangs].slice(0, 30).join(", ") || "none"}.`,
        );
      }
    }

    if (!result) {
      log("No usable captions. Downloading audio");
      const { parts } = await downloadAudio(info, dir);
      const stt = await transcribeParts(parts, opts.lang, log);
      result = {
        ...meta,
        duration: meta.duration ?? stt.segments.at(-1)?.end,
        source: stt.provider,
        transcriptLang: stt.language,
        segments: stt.segments,
        text: segmentsToText(stt.segments),
        fetchedAt: new Date().toISOString(),
      };
    }

    await mkdir(config.cacheDir, { recursive: true });
    await writeFile(cp, JSON.stringify(result));
    return result;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
