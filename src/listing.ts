/**
 * Profile listing for the fetch node: the newest videos of a channel or profile, inside a time window.
 *
 * The Worker sends the listing URLs (for example a YouTube channel's /videos and /shorts tabs).
 * yt-dlp lists each tab without downloading anything (--flat-playlist). Some tabs give no dates
 * (YouTube Shorts): then the node looks up each video, newest first, and stops at the window start.
 */
import { config } from "./config.js";
import { run } from "./run.js";
import { commonArgs, fetchInfo, type RawInfo } from "./ytdlp.js";

export interface ListEntry {
  url: string;
  id: string;
  title?: string;
  /** Unix seconds. YouTube tabs give day precision. */
  timestamp?: number;
  /** Seconds. */
  duration?: number;
}

export interface ListResult {
  title?: string;
  uploader?: string;
  /** Inside the window, newest first, at most `limit`. */
  entries: ListEntry[];
  /** Entries left out because no date could be found. */
  undated: number;
  /** A tab that failed while another one worked. */
  warnings: string[];
}

export interface ListIo {
  /** yt-dlp --flat-playlist -J for one listing URL. */
  flat(url: string, limit: number): Promise<RawInfo>;
  /** Full info for one video (for its date and duration). */
  info(url: string): Promise<RawInfo>;
}

/** Look up this many undated videos at the same time. */
const LOOKUP_PARALLEL = 3;

export const ytdlpIo: ListIo = {
  async flat(url, limit) {
    const args = [
      ...commonArgs(url),
      "--flat-playlist",
      "--playlist-end",
      String(limit),
      // YouTube tabs: a day-precision date from "3 days ago" (no extra request).
      "--extractor-args",
      "youtubetab:approximate_date",
      "-J",
      url,
    ];
    const { stdout } = await run(config.ytdlp, args, 180_000);
    return JSON.parse(stdout);
  },
  info: (url) => fetchInfo(url),
};

/** Unix seconds from yt-dlp's timestamp, or from upload_date (YYYYMMDD, UTC). */
export function entryTime(x: RawInfo): number | undefined {
  if (typeof x.timestamp === "number" && Number.isFinite(x.timestamp) && x.timestamp > 0) return Math.floor(x.timestamp);
  const d = typeof x.upload_date === "string" ? x.upload_date.match(/^(\d{4})(\d{2})(\d{2})$/) : null;
  if (d) return Math.floor(Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3])) / 1000);
  return undefined;
}

function toEntry(x: RawInfo): ListEntry | null {
  if (!x || x._type === "playlist") return null;
  const url = typeof x.url === "string" && /^https:\/\//.test(x.url) ? x.url : typeof x.webpage_url === "string" ? x.webpage_url : "";
  const id = typeof x.id === "string" || typeof x.id === "number" ? String(x.id) : "";
  if (!url || !id) return null;
  const duration = typeof x.duration === "number" && x.duration > 0 ? Math.round(x.duration) : undefined;
  return { url, id, title: typeof x.title === "string" ? x.title.slice(0, 300) : undefined, timestamp: entryTime(x), duration };
}

/**
 * Give undated entries a date, newest first, LOOKUP_PARALLEL at a time.
 * Tabs are in upload order, so once a whole group is older than `since`, the rest are too.
 * (A whole group, not one entry: a profile can pin an old video at the top.)
 * Returns how many entries were looked at; later undated entries are older than the window.
 */
async function fillDates(entries: ListEntry[], since: number, io: ListIo, onProgress?: () => void): Promise<number> {
  if (!entries.some((e) => e.timestamp === undefined)) return entries.length;
  for (let i = 0; i < entries.length; i += LOOKUP_PARALLEL) {
    const slice = entries.slice(i, i + LOOKUP_PARALLEL);
    await Promise.all(
      slice
        .filter((e) => e.timestamp === undefined)
        .map(async (e) => {
          try {
            const info = await io.info(e.url);
            e.timestamp = entryTime(info);
            if (!e.duration && typeof info.duration === "number" && info.duration > 0) e.duration = Math.round(info.duration);
            if (!e.title && typeof info.title === "string") e.title = info.title.slice(0, 300);
          } catch {
            /* stays undated and is left out */
          }
        }),
    );
    onProgress?.();
    const dated = slice.filter((e) => e.timestamp !== undefined);
    if (dated.length && dated.every((e) => e.timestamp! < since)) return i + slice.length;
  }
  return entries.length;
}

export async function listProfile(
  urls: string[],
  since: number,
  limit: number,
  io: ListIo = ytdlpIo,
  onProgress?: () => void,
): Promise<ListResult> {
  const warnings: string[] = [];
  let firstError: unknown;
  let title: string | undefined;
  let uploader: string | undefined;
  const all: ListEntry[] = [];
  let worked = 0;
  for (const url of urls) {
    let raw: RawInfo;
    try {
      raw = await io.flat(url, limit);
    } catch (e) {
      firstError ??= e;
      warnings.push(`${new URL(url).pathname}: ${String((e as Error)?.message ?? e).split("\n").pop()?.slice(0, 200)}`);
      continue;
    }
    worked++;
    onProgress?.();
    title ??= typeof raw.channel === "string" ? raw.channel : typeof raw.uploader === "string" ? raw.uploader : typeof raw.title === "string" ? raw.title : undefined;
    uploader ??= typeof raw.uploader_id === "string" ? raw.uploader_id : typeof raw.uploader === "string" ? raw.uploader : undefined;
    const entries = (Array.isArray(raw.entries) ? raw.entries : []).map(toEntry).filter((e): e is ListEntry => !!e).slice(0, limit);
    const looked = await fillDates(entries, since, io, onProgress);
    // Undated entries after the last lookup are older than the window: drop them without a count.
    all.push(...entries.filter((e, i) => i < looked || e.timestamp !== undefined));
  }
  if (!worked) throw firstError ?? new Error("No listing URL.");
  const seen = new Set<string>();
  let undated = 0;
  const inWindow: ListEntry[] = [];
  for (const e of all) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    if (e.timestamp === undefined) {
      undated++;
      continue;
    }
    if (e.timestamp >= since) inWindow.push(e);
  }
  inWindow.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
  return { title, uploader, entries: inWindow.slice(0, limit), undated, warnings };
}
