import { withTimestamps } from "./helpers.js";
import type { Transcript } from "./types.js";
import { fmtTime } from "./vtt.js";

export function formatTranscript(
  t: Transcript,
  opts: { timestamps?: boolean; maxChars?: number; description?: boolean } = {},
): string {
  const head: string[] = [`# ${t.title || "(untitled)"}`];
  const info = [
    t.uploader && `by ${t.uploader}`,
    t.platform,
    t.duration !== undefined && fmtTime(t.duration),
    `transcript: ${t.source}${t.transcriptLang ? ` (${t.transcriptLang})` : ""}`,
  ].filter(Boolean);
  head.push(info.join(" · "), t.url);
  if (opts.description !== false && t.description) {
    const d = t.description.length > 1500 ? t.description.slice(0, 1500) + " …" : t.description;
    head.push("", "## Caption / description", d);
  }
  let body = opts.timestamps ? withTimestamps(t) : t.text;
  if (!body.trim()) body = "(No speech found in this video.)";
  const max = opts.maxChars ?? 0;
  let note = "";
  if (max > 0 && body.length > max) {
    note = `\n\n[Cut at ${max} of ${body.length} characters. Call run_code to search or slice the full transcript.]`;
    body = body.slice(0, max);
  }
  return [...head, "", "## Transcript", body].join("\n") + note;
}
