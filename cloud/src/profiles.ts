/**
 * Profile links: which creator, on which platform, and where the node lists their videos.
 * See docs/profile-transcripts.md for what each platform allows.
 */
import { canonicalId, ClerkError, isSupportedHost, normalizeUrl } from "./canonical";
import type { ListEntry } from "./types";

export interface Profile {
  platform: "YouTube" | "TikTok";
  /** As the user knows it, e.g. "@mkbhd". */
  handle: string;
  /** The normalized profile link. */
  url: string;
  /** Listing URLs for the node (built here, never taken raw from the user). */
  listUrls: string[];
}

/** Hosts a listed video may be on, per platform. A listing never adds videos from elsewhere. */
export const PLATFORM_HOSTS: Record<string, string[]> = {
  YouTube: ["youtube.com", "youtu.be"],
  TikTok: ["tiktok.com"],
};

export const MAX_DAYS = 90;
export const MAX_VIDEOS = 50;
export const DEFAULT_DAYS = 30;
export const DEFAULT_VIDEOS = 20;

const LINKS_HINT =
  "Copy the links of the posts you want from the app and send them together: Clerk can transcribe up to 50 links in one request.";

/** Platforms whose profile pages need a login, so Clerk does not list them. */
const LOGIN_WALLED: Record<string, string> = {
  "instagram.com": "Instagram",
  "x.com": "X",
  "twitter.com": "X",
  "facebook.com": "Facebook",
  "linkedin.com": "LinkedIn",
  "threads.net": "Threads",
  "threads.com": "Threads",
};

const YT_HANDLE = /^@[\w.-]{1,100}$/;
const YT_CHANNEL = /^UC[\w-]{20,30}$/;

export function parseProfile(raw: string): Profile {
  const u = normalizeUrl(raw);
  const host = u.hostname.replace(/^(www|m|mobile)\./, "");
  const parts = u.pathname.split("/").filter(Boolean);

  if (canonicalId(u) !== `url:${u.toString()}`) {
    throw new ClerkError("BAD_URL", "That is a link to one video, not a profile. Use get_transcript for one video.");
  }
  const walled = LOGIN_WALLED[host];
  if (walled) {
    throw new ClerkError(
      "UNSUPPORTED",
      `${walled} shows a profile's posts only to logged-in users, so Clerk cannot list them. ${LINKS_HINT}`,
    );
  }

  if (host === "youtube.com") {
    let base: string | null = null;
    let handle = "";
    let rest: string[] = [];
    if (parts[0] && YT_HANDLE.test(parts[0])) {
      base = `https://www.youtube.com/${parts[0]}`;
      handle = parts[0];
      rest = parts.slice(1);
    } else if (parts[0] === "channel" && parts[1] && YT_CHANNEL.test(parts[1])) {
      base = `https://www.youtube.com/channel/${parts[1]}`;
      handle = parts[1];
      rest = parts.slice(2);
    } else if ((parts[0] === "c" || parts[0] === "user") && parts[1] && /^[\w.-]{1,100}$/.test(parts[1])) {
      base = `https://www.youtube.com/${parts[0]}/${parts[1]}`;
      handle = parts[1];
      rest = parts.slice(2);
    }
    if (!base) throw new ClerkError("BAD_URL", "Send a YouTube channel link, for example youtube.com/@name.");
    const tab = rest[0]?.toLowerCase();
    const tabs = tab === "videos" ? ["videos"] : tab === "shorts" ? ["shorts"] : ["videos", "shorts"];
    if (tab && !["videos", "shorts", "featured"].includes(tab)) {
      throw new ClerkError("UNSUPPORTED", "Clerk reads a channel's Videos and Shorts. Send the channel link, or its /videos or /shorts tab.");
    }
    return { platform: "YouTube", handle, url: base, listUrls: tabs.map((t) => `${base}/${t}`) };
  }

  if (host === "tiktok.com") {
    const name = parts[0];
    if (!name || !/^@[\w.-]{1,100}$/.test(name) || parts.length > 1) {
      throw new ClerkError("BAD_URL", "Send a TikTok profile link, for example tiktok.com/@name.");
    }
    const url = `https://www.tiktok.com/${name}`;
    return { platform: "TikTok", handle: name, url, listUrls: [url] };
  }

  if (isSupportedHost(u.hostname)) {
    throw new ClerkError("UNSUPPORTED", `Clerk can list YouTube channels and TikTok profiles. For this site: ${LINKS_HINT}`);
  }
  throw new ClerkError("UNSUPPORTED", "Clerk can list YouTube channels and TikTok profiles.");
}

export function clampDays(days: unknown): number {
  const n = Math.floor(Number(days ?? DEFAULT_DAYS));
  return Number.isFinite(n) ? Math.max(1, Math.min(MAX_DAYS, n)) : DEFAULT_DAYS;
}

export function clampVideos(n: unknown): number {
  const v = Math.floor(Number(n ?? DEFAULT_VIDEOS));
  return Number.isFinite(v) ? Math.max(1, Math.min(MAX_VIDEOS, v)) : DEFAULT_VIDEOS;
}

export interface PlannedItem {
  url: string;
  title?: string;
  postedAt?: number;
  duration?: number;
  status: "pending" | "skipped";
  errorCode?: "TOO_LONG" | "QUOTA";
  error?: string;
}

/**
 * Which listed videos to transcribe: inside the window, newest first, at most `maxVideos`.
 * Videos over the plan's length are skipped. Only `allowance` videos are pending: the rest are
 * skipped for the monthly limit, so the user sees what was left out.
 */
export function planItems(
  entries: ListEntry[],
  opts: { since: number; maxVideos: number; maxDurationSec: number; allowance: number; planName: string; hosts?: string[] },
): PlannedItem[] {
  const seen = new Set<string>();
  const picked = entries
    .filter((e) => e.timestamp !== undefined && e.timestamp >= opts.since)
    .filter((e) => {
      let key: string;
      try {
        const u = normalizeUrl(e.url);
        if (!isSupportedHost(u.hostname)) return false;
        const h = u.hostname.toLowerCase();
        if (opts.hosts && !opts.hosts.some((d) => h === d || h.endsWith(`.${d}`))) return false;
        key = canonicalId(u);
      } catch {
        return false;
      }
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))
    .slice(0, opts.maxVideos);
  let left = Math.max(0, opts.allowance);
  return picked.map((e) => {
    const base = { url: normalizeUrl(e.url).toString(), title: e.title, postedAt: e.timestamp, duration: e.duration };
    if (e.duration && e.duration > opts.maxDurationSec) {
      return {
        ...base,
        status: "skipped" as const,
        errorCode: "TOO_LONG" as const,
        error: `${Math.round(e.duration / 60)} min: longer than the ${opts.planName} plan allows (${Math.round(opts.maxDurationSec / 60)} min).`,
      };
    }
    if (left <= 0) {
      return { ...base, status: "skipped" as const, errorCode: "QUOTA" as const, error: "Not transcribed: monthly limit reached." };
    }
    left--;
    return { ...base, status: "pending" as const };
  });
}

/** A list of video links (for platforms without profile listing). */
export function planLinks(urls: string[]): PlannedItem[] {
  if (!Array.isArray(urls) || !urls.length) throw new ClerkError("BAD_URL", "Send at least one video link.");
  if (urls.length > MAX_VIDEOS) throw new ClerkError("BAD_URL", `Send at most ${MAX_VIDEOS} links at a time.`);
  const seen = new Set<string>();
  const out: PlannedItem[] = [];
  for (const raw of urls) {
    const u = normalizeUrl(String(raw));
    if (!isSupportedHost(u.hostname)) throw new ClerkError("UNSUPPORTED", `This site is not supported: ${u.hostname}.`);
    const id = canonicalId(u);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ url: u.toString(), status: "pending" });
  }
  return out;
}
