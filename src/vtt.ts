import type { Segment } from "./types.js";

function ts(s: string): number {
  const parts = s.trim().replace(",", ".").split(":").map(Number);
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

function clean(line: string): string {
  return line
    .replace(/<\d{2}:\d{2}:\d{2}[.,]\d{3}>/g, "") // inline word timings
    .replace(/<\/?[^>]+>/g, "") // <c>, <i>, <v Name> ...
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parse WebVTT or SRT into segments. Removes the rolling-duplicate lines that
 * YouTube auto-captions produce (each cue repeats the previous line).
 */
export function parseSubtitles(raw: string): Segment[] {
  const blocks = raw.replace(/\r/g, "").split(/\n\n+/);
  const out: Segment[] = [];
  let lastLine = "";
  for (const block of blocks) {
    const lines = block.split("\n");
    const i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) continue;
    const [a, b] = lines[i].split("-->");
    const start = ts(a);
    const end = ts(b.trim().split(/\s+/)[0]);
    const textLines = lines.slice(i + 1).map(clean).filter(Boolean);
    const fresh: string[] = [];
    for (const l of textLines) {
      if (l === lastLine) continue;
      fresh.push(l);
      lastLine = l;
    }
    if (!fresh.length) continue;
    const text = fresh.join(" ");
    const prev = out[out.length - 1];
    if (prev && prev.text === text) {
      prev.end = end;
      continue;
    }
    out.push({ start, end, text });
  }
  return out;
}

export function segmentsToText(segments: Segment[]): string {
  return segments
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
