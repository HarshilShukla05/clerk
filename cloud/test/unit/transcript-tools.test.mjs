import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { TRANSCRIPT_TOOLS } from "../../src/transcript-tools";

// Execute the source delivered to the browser. Expected files below are written
// independently, so a formatter that drops cues or changes timecodes fails.
const tools = runInNewContext(TRANSCRIPT_TOOLS +
  ";({ sourceLink, timedSegments, cueTime, matches, passages, exportTranscript })", { URL });
const item = {
  title: "Research / notes", url: "https://www.youtube.com/watch?v=abc",
  text: "नमस्ते. A useful quote.",
  segments: [
    { start: 0, end: 1.234, text: "नमस्ते." },
    { start: 61.005, end: 62.125, text: "A useful quote." },
  ],
};

describe("transcript downloads", () => {
  it("preserves exact plain text and creates a safe portable filename", () => {
    expect(tools.exportTranscript(item, "txt")).toMatchObject({
      filename: "clerk-Research notes.txt", text: item.text, type: "text/plain;charset=utf-8",
    });
    expect(tools.exportTranscript({ ...item, title: "../../CON\n" }, "txt").filename).toBe("clerk-CON.txt");
    expect(tools.exportTranscript({ ...item, title: "..." }, "txt").filename).toBe("clerk-transcript.txt");
  });
  it("writes Markdown with source attribution and escapes untrusted markup", () => {
    expect(tools.exportTranscript(item, "md").text).toBe(
      "# Research / notes\n\nSource: <https://www.youtube.com/watch?v=abc>\n\nनमस्ते\\. A useful quote\\.\n");
    const text = tools.exportTranscript({ ...item, title: "# title\nnext", text: "<img> [click](javascript:alert(1))" }, "md").text;
    expect(text).toContain("# \\# title next");
    expect(text).toContain("&lt;img\\>");
    expect(text).toContain("\\[click\\]\\(javascript:alert\\(1\\)\\)");
    expect(tools.exportTranscript({ ...item, text: "&lt;literal&gt;" }, "md").text).toContain("&amp;lt;literal&amp;gt;");
  });
  it("writes SRT and VTT from the original cue timing, including fractional seconds", () => {
    expect(tools.exportTranscript(item, "srt").text).toBe(
      "1\n00:00:00,000 --> 00:00:01,234\nनमस्ते.\n\n2\n00:01:01,005 --> 00:01:02,125\nA useful quote.\n");
    expect(tools.exportTranscript(item, "vtt").text).toBe(
      "WEBVTT\n\n00:00:00.000 --> 00:00:01.234\nनमस्ते.\n\n00:01:01.005 --> 00:01:02.125\nA useful quote.\n");
    expect(tools.cueTime(3599.9996)).toBe("01:00:00.000");
    expect(tools.cueTime(36001.005, ",")).toBe("10:00:01,005");
  });
  it("keeps cue text from becoming subtitle markup or an extra cue", () => {
    const result = tools.exportTranscript({ ...item, segments: [{ start: 0, end: 1, text: "<b>A & B</b>\n\n00 --> 99" }] }, "vtt");
    expect(result.text).toContain("&lt;b&gt;A &amp; B&lt;/b&gt; 00 --&gt; 99");
  });
  it.each([
    undefined, [], [{ start: -1, end: 1, text: "words" }],
    [{ start: 1, end: 1, text: "words" }], [{ start: 1, end: 0, text: "words" }],
    [{ start: 0, end: Infinity, text: "words" }], [{ start: NaN, end: 2, text: "words" }],
    [{ start: 0, end: 0.0001, text: "words" }], [{ start: "0", end: 1, text: "words" }],
    [...item.segments, { start: 4, end: 5, text: " " }],
    [item.segments[1], item.segments[0]],
  ].map(segments => ({ segments })))("refuses unavailable or invalid timing without inventing or silently dropping cues: %j", ({ segments }) => {
    const value = { ...item, segments };
    expect(tools.timedSegments(value)).toHaveLength(0);
    expect(() => tools.exportTranscript(value, "srt")).toThrow(/no usable timestamps/);
    expect(tools.exportTranscript(value, "txt").text).toBe(item.text);
  });
  it("refuses empty text and unsupported formats", () => {
    expect(() => tools.exportTranscript({ ...item, text: " " }, "txt")).toThrow(/no transcript/);
    expect(() => tools.exportTranscript(item, "html")).toThrow(/Unknown/);
  });
});

describe("passage search and source links", () => {
  it("finds literal case-insensitive phrases across cue boundaries with source timing", () => {
    expect(tools.passages(item, "USEFUL QUOTE")).toEqual([{ start: 61.005, text: "A useful quote." }]);
    expect(tools.passages(item, "नमस्ते. A")).toEqual([{ start: 0, text: item.text }]);
    expect(tools.passages(item, "absent")).toEqual([]);
    expect(tools.passages(item, " ")).toEqual([]);
  });
  it("treats regex operators as text and uses original Unicode match offsets", () => {
    expect(tools.matches("a.* [x] $ {x} (a) \\ end", ".*")[0].index).toBe(1);
    for (const query of ["[x]", "$", "{x}", "(a)", "\\"]) {
      expect(tools.matches("a.* [x] $ {x} (a) \\ end", query)).toHaveLength(1);
    }
    expect(tools.matches("İ quote", "quote")[0].index).toBe(2);
  });
  it("deduplicates hits in one cue and supports old text-only history", () => {
    expect(tools.passages({ ...item, segments: [{ start: 0, end: 1, text: "word word" }] }, "word")).toHaveLength(1);
    expect(tools.passages({ text: item.text }, "quote")).toEqual([{ text: item.text }]);
  });
  it("seeks on supported YouTube links and leaves other platform URLs intact", () => {
    expect(tools.sourceLink(item.url + "&t=9&start=8#fragment", 61.9)).toBe(item.url + "&t=61s");
    expect(tools.sourceLink("https://youtu.be/abc", 5)).toBe("https://youtu.be/abc?t=5s");
    expect(tools.sourceLink("https://m.youtube.com/shorts/abc", 5)).toBe("https://m.youtube.com/shorts/abc?t=5s");
    expect(tools.sourceLink("https://www.instagram.com/reel/abc/", 5)).toBe("https://www.instagram.com/reel/abc/");
    expect(tools.sourceLink("https://youtube.com.evil.example/watch?v=a", 5)).toBe("https://youtube.com.evil.example/watch?v=a");
  });
  it("rejects script URLs, embedded credentials and malformed links", () => {
    for (const url of ["javascript:alert(1)", "data:text/html,hi", "https://user:secret@example.com/", "broken"]) {
      expect(tools.sourceLink(url)).toBeNull();
    }
  });
});
