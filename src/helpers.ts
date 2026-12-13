import type { Segment, Transcript } from "./types.js";
import { fmtTime } from "./vtt.js";

export { fmtTime };

/** Transcript as lines: "[m:ss] text". Merges segments into lines of about `every` seconds. */
export function withTimestamps(t: Pick<Transcript, "segments">, every = 15): string {
  const lines: string[] = [];
  let cur: Segment | null = null;
  for (const s of t.segments) {
    if (cur && s.start - cur.start < every) {
      cur.text += " " + s.text;
      cur.end = s.end;
    } else {
      if (cur) lines.push(`[${fmtTime(cur.start)}] ${cur.text}`);
      cur = { ...s };
    }
  }
  if (cur) lines.push(`[${fmtTime(cur.start)}] ${cur.text}`);
  return lines.join("\n");
}

/** Find segments that match a string (case-insensitive) or RegExp, with nearby context. */
export function search(
  t: Pick<Transcript, "segments">,
  query: string | RegExp,
  contextSeconds = 10,
): { start: number; time: string; text: string }[] {
  const re = typeof query === "string" ? new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : query;
  const hits: { start: number; time: string; text: string }[] = [];
  for (const s of t.segments) {
    if (!re.test(s.text)) continue;
    const ctx = t.segments
      .filter((o) => o.end >= s.start - contextSeconds && o.start <= s.end + contextSeconds)
      .map((o) => o.text)
      .join(" ");
    hits.push({ start: s.start, time: fmtTime(s.start), text: ctx });
  }
  return hits;
}

/** Text spoken between two times (seconds). */
export function slice(t: Pick<Transcript, "segments">, from: number, to: number): string {
  return t.segments
    .filter((s) => s.end > from && s.start < to)
    .map((s) => s.text)
    .join(" ");
}

/** Split the transcript text into chunks of at most maxChars, on sentence or word boundaries. */
export function chunks(t: Pick<Transcript, "text">, maxChars = 8000): string[] {
  const out: string[] = [];
  let rest = t.text;
  while (rest.length > maxChars) {
    let cut = rest.lastIndexOf(". ", maxChars);
    if (cut < maxChars * 0.5) cut = rest.lastIndexOf(" ", maxChars);
    if (cut <= 0) cut = maxChars;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1);
  }
  if (rest.trim()) out.push(rest.trim());
  return out;
}
