// Shared browser helpers. The app includes this exact source in its hashed script;
// unit tests execute the same source, without a DOM or a transcription service.
export const TRANSCRIPT_TOOLS = String.raw`
function sourceLink(value, seconds) {
  try {
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (Number.isFinite(seconds) && seconds >= 0 &&
        (host === "youtu.be" || ((host === "youtube.com" || host === "m.youtube.com") &&
        (url.pathname === "/watch" || url.pathname.startsWith("/shorts/"))))) {
      url.searchParams.delete("start");
      url.searchParams.set("t", Math.floor(seconds) + "s");
      url.hash = "";
    }
    return url.href;
  } catch { return null; }
}
function timedSegments(item) {
  if (!Array.isArray(item.segments)) return [];
  const cues = item.segments.filter(s => typeof s?.text === "string" && s.text.trim());
  // A partial subtitle file can silently omit speech. Refuse export if any cue
  // has unusable timing; never estimate an end time from the next cue.
  if (!cues.length || cues.length !== item.segments.length || cues.some((s, i) =>
    !Number.isFinite(s.start) || !Number.isFinite(s.end) || s.start < 0 ||
    (i > 0 && s.start < cues[i - 1].start) ||
    !Number.isSafeInteger(Math.round(s.end * 1000)) ||
    Math.round(s.end * 1000) <= Math.round(s.start * 1000))) return [];
  return cues;
}
function cueTime(seconds, separator = ".") {
  const ms = Math.round(seconds * 1000);
  const pad = n => String(n).padStart(2, "0");
  return pad(Math.floor(ms / 3600000)) + ":" + pad(Math.floor(ms / 60000) % 60) +
    ":" + pad(Math.floor(ms / 1000) % 60) + separator + String(ms % 1000).padStart(3, "0");
}
function passageTime(seconds) {
  return cueTime(Math.floor(seconds)).replace(/\.\d{3}$/, "").replace(/^00:/, "");
}
function matches(text, query) {
  if (!query.trim()) return [];
  const escaped = query.trim().replace(/[.*+?^$\{\}()|[\]\\]/g, "\\$&");
  return Array.from(text.matchAll(new RegExp(escaped, "giu")));
}
function passages(item, query) {
  const cues = timedSegments(item);
  if (!cues.length) return matches(item.text, query).length ? [{ text: item.text }] : [];
  let offset = 0;
  const spans = cues.map(cue => {
    const span = { cue, from: offset, to: offset + cue.text.length };
    offset = span.to + 1;
    return span;
  });
  const text = cues.map(s => s.text).join(" ");
  const found = new Map();
  let first = 0, last = 0;
  for (const hit of matches(text, query)) {
    while (first < spans.length && spans[first].to <= hit.index) first++;
    if (first === spans.length) continue;
    last = Math.max(last, first);
    while (last + 1 < spans.length && spans[last + 1].from < hit.index + hit[0].length) last++;
    const key = first + ":" + last;
    if (!found.has(key)) found.set(key, {
      text: cues.slice(first, last + 1).map(s => s.text).join(" "), start: cues[first].start,
    });
  }
  return Array.from(found.values());
}
function exportTranscript(item, format) {
  if (typeof item.text !== "string" || !item.text.trim()) throw new Error("There is no transcript to download.");
  const stem = (String(item.title || "transcript").normalize("NFKC")
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^[. ]+|[. ]+$/g, "").slice(0, 80).trim() || "transcript");
  // Prefix also avoids reserved device names such as CON and NUL on Windows.
  const filename = "clerk-" + stem + "." + format;
  if (format === "txt") return { filename, type: "text/plain;charset=utf-8", text: item.text };
  if (format === "md") {
    const escape = s => String(s).replace(/([\\\x60*_{}\[\]()#+.!|>~-])/g, "\\$1")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const source = sourceLink(item.url);
    return { filename, type: "text/markdown;charset=utf-8", text:
      "# " + escape(String(item.title || "Transcript").replace(/\s+/g, " ")) + "\n\n" +
      (source ? "Source: <" + source.replace(/</g, "%3C").replace(/>/g, "%3E") + ">\n\n" : "") +
      escape(item.text) + "\n" };
  }
  if (format !== "srt" && format !== "vtt") throw new Error("Unknown download format.");
  const cues = timedSegments(item);
  if (!cues.length) throw new Error("This saved transcript has no usable timestamps. Download TXT or Markdown.");
  const text = cues.map((s, i) => {
    const words = s.text.trim().replace(/\s*\r?\n\s*/g, " ")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return (format === "srt" ? (i + 1) + "\n" : "") +
      cueTime(s.start, format === "srt" ? "," : ".") + " --> " +
      cueTime(s.end, format === "srt" ? "," : ".") + "\n" + words;
  }).join("\n\n") + "\n";
  return { filename, type: format === "vtt" ? "text/vtt;charset=utf-8" : "application/x-subrip;charset=utf-8",
    text: (format === "vtt" ? "WEBVTT\n\n" : "") + text };
}
`;
