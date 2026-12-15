/** Share-tracking parameters that never change which video a link points to. */
const TRACKING = /^(utm_|igsh|igshid|knvt|si$|feature$|fbclid|ref$|ref_src|share_|_r$|is_from_webapp|sender_device|_t$|mibextid|rdid|xmt|s$)/i;

export function normalizeUrl(input: string): URL {
  const raw = input.trim().replace(/^<|>$/g, "");
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) && !/^https?:\/\//i.test(raw)) {
    throw new ClerkError("BAD_URL", "Only http and https links are supported.");
  }
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new ClerkError("BAD_URL", `That does not look like a link: ${input.slice(0, 200)}`);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new ClerkError("BAD_URL", "Only http and https links are supported.");
  if (isPrivateHost(u.hostname)) throw new ClerkError("BAD_URL", "Private and local addresses are not allowed.");
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.hash = "";
  u.hostname = u.hostname.toLowerCase();
  return u;
}

function isPrivateHost(h: string): boolean {
  const host = h.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  if (host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) return host.includes(":");
  return false;
}

/**
 * A stable id for the video behind a link, so that different share forms of the
 * same video hit the same cache entry. Falls back to the normalized URL.
 */
export function canonicalId(u: URL): string {
  const host = u.hostname.replace(/^(www|m|mobile|music)\./, "");
  const path = u.pathname;
  let m: RegExpMatchArray | null;
  if (host === "instagram.com" && (m = path.match(/^\/(?:[\w.]+\/)?(?:reel|reels|p|tv)\/([\w-]+)/))) return `instagram:${m[1]}`;
  if (host === "youtube.com") {
    const v = u.searchParams.get("v");
    if (path === "/watch" && v) return `youtube:${v}`;
    if ((m = path.match(/^\/(?:shorts|live|embed|v)\/([\w-]{6,})/))) return `youtube:${m[1]}`;
  }
  if (host === "youtu.be" && (m = path.match(/^\/([\w-]{6,})/))) return `youtube:${m[1]}`;
  if (host === "tiktok.com" && (m = path.match(/\/video\/(\d+)/))) return `tiktok:${m[1]}`;
  if ((host === "x.com" || host === "twitter.com") && (m = path.match(/\/status(?:es)?\/(\d+)/))) return `x:${m[1]}`;
  if ((host === "facebook.com" || host === "fb.watch") && (m = path.match(/\/(?:reel|videos)\/(\d+)/))) return `facebook:${m[1]}`;
  if (host === "vimeo.com" && (m = path.match(/^\/(\d+)/))) return `vimeo:${m[1]}`;
  return `url:${u.toString()}`;
}

export class ClerkError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export type ErrorCode =
  | "BAD_URL"
  | "NOT_SIGNED_IN"
  | "QUOTA"
  | "TOO_LONG"
  | "RATE_LIMITED"
  | "NO_NODES"
  | "TIMEOUT"
  | "LOGIN_REQUIRED"
  | "NOT_FOUND"
  | "UNSUPPORTED"
  | "NO_SPEECH"
  | "FETCH_FAILED"
  | "STT_FAILED"
  | "STT_UNAVAILABLE"
  | "BUSY"
  | "INTERNAL";

export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Sites the public service accepts. Fetch nodes run on home networks, so we do
 * not let users point them at arbitrary hosts.
 */
export const SUPPORTED_SITES = [
  "instagram.com", "youtube.com", "youtu.be", "tiktok.com", "x.com", "twitter.com",
  "facebook.com", "fb.watch", "threads.net", "threads.com", "vimeo.com", "reddit.com", "redd.it",
  "linkedin.com", "snapchat.com", "pinterest.com", "pin.it", "twitch.tv", "dailymotion.com",
  "soundcloud.com", "podcasts.apple.com", "open.spotify.com", "loom.com", "rumble.com",
  "bilibili.com", "ted.com", "streamable.com", "kick.com", "bsky.app",
];

export function isSupportedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return SUPPORTED_SITES.some((s) => h === s || h.endsWith(`.${s}`));
}
