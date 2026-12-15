import { describe, expect, it } from "vitest";
import { canonicalId, isSupportedHost, normalizeUrl } from "../../src/canonical";
import { fmtTime, formatTranscript, search, withTimestamps } from "../../src/format";
import { currentPeriod, planFor } from "../../src/plans";
import { readCookie, sign, verify } from "../../src/session";
import type { Env } from "../../src/env";
import type { Transcript } from "../../src/types";

const id = (s: string) => canonicalId(normalizeUrl(s));

describe("normalizeUrl", () => {
  it("strips share tracking and fragments", () => {
    expect(normalizeUrl("https://www.instagram.com/reel/ABC123/?igsh=xyz&utm_source=ig#x").toString()).toBe("https://www.instagram.com/reel/ABC123/");
    expect(normalizeUrl("youtu.be/dQw4w9WgXcQ?si=abc").toString()).toBe("https://youtu.be/dQw4w9WgXcQ");
    expect(normalizeUrl("<https://x.com/a/status/1?s=20>").toString()).toBe("https://x.com/a/status/1");
  });
  it.each(["http://localhost/x", "http://127.0.0.1/", "http://10.0.0.5/a", "http://192.168.1.1", "http://172.20.1.1", "http://[::1]/", "http://169.254.169.254/latest", "http://router.local/"])(
    "refuses private address %s",
    (u) => expect(() => normalizeUrl(u)).toThrowError(/Private/),
  );
  it("refuses non-links and other schemes", () => {
    expect(() => normalizeUrl("not a url at all")).toThrow();
    expect(() => normalizeUrl("ftp://example.com/a")).toThrowError(/http/);
  });
});

describe("canonicalId", () => {
  it("maps share forms of one video to one id", () => {
    expect(id("https://www.youtube.com/watch?v=jNQXAC9IVRw&t=3")).toBe("youtube:jNQXAC9IVRw");
    expect(id("https://youtu.be/jNQXAC9IVRw?si=1")).toBe("youtube:jNQXAC9IVRw");
    expect(id("https://m.youtube.com/shorts/jNQXAC9IVRw")).toBe("youtube:jNQXAC9IVRw");
    expect(id("https://www.instagram.com/reel/C1x_y-Z/?igsh=1")).toBe("instagram:C1x_y-Z");
    expect(id("https://instagram.com/someone/reel/C1x_y-Z/")).toBe("instagram:C1x_y-Z");
    expect(id("https://www.instagram.com/p/C1x_y-Z/")).toBe("instagram:C1x_y-Z");
    expect(id("https://www.tiktok.com/@a.b/video/7301234567890?is_from_webapp=1")).toBe("tiktok:7301234567890");
    expect(id("https://twitter.com/a/status/123")).toBe(id("https://x.com/b/status/123?s=20"));
    expect(id("https://vimeo.com/76979871")).toBe("vimeo:76979871");
  });
  it("falls back to the clean URL", () => {
    expect(id("https://www.ted.com/talks/abc?utm_medium=x")).toBe("url:https://www.ted.com/talks/abc");
  });
});

describe("isSupportedHost", () => {
  it("accepts subdomains of supported sites only", () => {
    expect(isSupportedHost("www.instagram.com")).toBe(true);
    expect(isSupportedHost("vm.tiktok.com")).toBe(true);
    expect(isSupportedHost("evilinstagram.com")).toBe(false);
    expect(isSupportedHost("instagram.com.evil.net")).toBe(false);
    expect(isSupportedHost("example.com")).toBe(false);
  });
});

const T: Transcript = {
  url: "https://youtu.be/x", id: "x", platform: "youtube", title: "Talk", duration: 75, source: "captions", transcriptLang: "en",
  segments: [
    { start: 0, end: 4, text: "hello world" },
    { start: 5, end: 9, text: "pricing starts here" },
    { start: 20, end: 25, text: "the end" },
  ],
  text: "hello world pricing starts here the end",
  fetchedAt: "2026-12-13T00:00:00Z",
};

describe("format", () => {
  it("formats times", () => {
    expect(fmtTime(0)).toBe("0:00");
    expect(fmtTime(75.9)).toBe("1:15");
    expect(fmtTime(3725)).toBe("1:02:05");
  });
  it("groups lines for timestamps", () => {
    expect(withTimestamps(T.segments)).toBe("[0:00] hello world pricing starts here\n[0:20] the end");
  });
  it("finds a phrase with context", () => {
    const hits = search(T.segments, "PRICING", 5);
    expect(hits).toHaveLength(1);
    expect(hits[0].time).toBe("0:05");
    expect(hits[0].text).toContain("hello world");
  });
  it("pages long transcripts and says how to continue", () => {
    const first = formatTranscript(T, { maxChars: 11 });
    expect(first).toContain("hello world");
    expect(first).toContain("offset=11");
    const rest = formatTranscript(T, { maxChars: 100, offset: 11 });
    expect(rest).toContain("from character 11");
    expect(rest).not.toContain("offset=");
  });
});

describe("plans", () => {
  it("falls back to free when pro has expired", () => {
    const past = Math.floor(Date.now() / 1000) - 10;
    expect(planFor("pro", past).id).toBe("free");
    expect(planFor("pro", past + 3600).id).toBe("pro");
    expect(planFor(null).id).toBe("free");
  });
  it("uses UTC months", () => {
    expect(currentPeriod(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12");
  });
});

describe("session cookies", () => {
  const env = { SESSION_SECRET: "test-secret-0123456789" } as unknown as Env;
  it("verifies its own signature and refuses changed values", async () => {
    const s = await sign(env, "user-1");
    expect(await verify(env, s)).toBe("user-1");
    expect(await verify(env, s.replace("user-1", "user-2"))).toBeNull();
    expect(await verify({ SESSION_SECRET: "other-secret-xxxxxxxx" } as unknown as Env, s)).toBeNull();
  });
  it("reads cookies", () => {
    const r = new Request("https://a/", { headers: { cookie: "a=1; __Host-x=y%3Dz; b=2" } });
    expect(readCookie(r, "__Host-x")).toBe("y=z");
    expect(readCookie(r, "c")).toBeNull();
  });
});
