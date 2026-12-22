import { describe, expect, it } from "vitest";
import { ClerkError } from "../../src/canonical";
import { canRun } from "../../src/routing";
import { clampDays, clampVideos, parseProfile, planItems, planLinks } from "../../src/profiles";

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof ClerkError ? `${e.code}: ${e.message}` : String(e);
  }
  return "no error";
};

describe("parseProfile", () => {
  it("reads YouTube handles, tabs, channel IDs and legacy names", () => {
    expect(parseProfile("https://www.youtube.com/@mkbhd")).toEqual({
      platform: "YouTube",
      handle: "@mkbhd",
      url: "https://www.youtube.com/@mkbhd",
      listUrls: ["https://www.youtube.com/@mkbhd/videos", "https://www.youtube.com/@mkbhd/shorts"],
    });
    expect(parseProfile("youtube.com/@mkbhd/shorts?si=abc").listUrls).toEqual(["https://www.youtube.com/@mkbhd/shorts"]);
    expect(parseProfile("https://m.youtube.com/@mkbhd/videos").listUrls).toEqual(["https://www.youtube.com/@mkbhd/videos"]);
    expect(parseProfile("https://www.youtube.com/@mkbhd/featured").listUrls).toHaveLength(2);
    expect(parseProfile("https://www.youtube.com/channel/UCBJycsmduvYEL83R_U4JriQ").url).toBe(
      "https://www.youtube.com/channel/UCBJycsmduvYEL83R_U4JriQ",
    );
    expect(parseProfile("https://www.youtube.com/user/marquesbrownlee").handle).toBe("marquesbrownlee");
  });

  it("reads TikTok profiles", () => {
    expect(parseProfile("https://www.tiktok.com/@khaby.lame?lang=en")).toEqual({
      platform: "TikTok",
      handle: "@khaby.lame",
      url: "https://www.tiktok.com/@khaby.lame",
      listUrls: ["https://www.tiktok.com/@khaby.lame"],
    });
  });

  it("refuses login-walled profiles with the links path", () => {
    const ig = code(() => parseProfile("https://www.instagram.com/edward.builds?evlk=MW9jdzdodTF6YmU4aw%3D%3D"));
    expect(ig).toMatch(/^UNSUPPORTED: Instagram shows a profile's posts only to logged-in users/);
    expect(ig).toMatch(/up to 50 links/);
    expect(code(() => parseProfile("https://www.instagram.com/edward.builds/reels/"))).toMatch(/^UNSUPPORTED: Instagram/);
    expect(code(() => parseProfile("https://x.com/NASA"))).toMatch(/^UNSUPPORTED: X shows/);
    expect(code(() => parseProfile("https://twitter.com/NASA/media"))).toMatch(/^UNSUPPORTED: X shows/);
    expect(code(() => parseProfile("https://www.linkedin.com/in/someone"))).toMatch(/^UNSUPPORTED: LinkedIn/);
  });

  it("tells the user when a link is one video, not a profile", () => {
    expect(code(() => parseProfile("https://youtu.be/dQw4w9WgXcQ"))).toMatch(/^BAD_URL: That is a link to one video/);
    expect(code(() => parseProfile("https://www.instagram.com/reel/ABC123/"))).toMatch(/^BAD_URL: That is a link to one video/);
    expect(code(() => parseProfile("https://www.tiktok.com/@a/video/123"))).toMatch(/^BAD_URL: That is a link to one video/);
  });

  it("refuses other forms, other sites and private hosts", () => {
    expect(code(() => parseProfile("https://www.youtube.com/playlist?list=PL1"))).toMatch(/^BAD_URL: Send a YouTube channel link/);
    expect(code(() => parseProfile("https://www.youtube.com/@a/community"))).toMatch(/^UNSUPPORTED: Clerk reads a channel's Videos and Shorts/);
    expect(code(() => parseProfile("https://www.tiktok.com/@a/likes"))).toMatch(/^BAD_URL: Send a TikTok profile link/);
    expect(code(() => parseProfile("https://vimeo.com/someone"))).toMatch(/^UNSUPPORTED: Clerk can list YouTube channels and TikTok profiles. For this site/);
    expect(code(() => parseProfile("https://example.com/@a"))).toMatch(/^UNSUPPORTED/);
    expect(code(() => parseProfile("http://127.0.0.1/@a"))).toMatch(/^BAD_URL/);
    expect(code(() => parseProfile("javascript:alert(1)"))).toMatch(/^BAD_URL/);
  });
});

describe("limits", () => {
  it("clamps days and videos", () => {
    expect([clampDays(undefined), clampDays(0), clampDays(60), clampDays(500), clampDays("x")]).toEqual([30, 1, 60, 90, 30]);
    expect([clampVideos(undefined), clampVideos(-3), clampVideos(7.9), clampVideos(99)]).toEqual([20, 1, 7, 50]);
  });
});

describe("planItems", () => {
  const now = 1_800_000_000;
  const since = now - 30 * 86400;
  const e = (id: string, daysAgo: number, duration = 60, url = `https://www.youtube.com/watch?v=${id}`) => ({
    url,
    id,
    title: id,
    timestamp: now - daysAgo * 86400,
    duration,
  });
  const base = { since, maxVideos: 20, maxDurationSec: 600, allowance: 25, planName: "Free" };

  it("keeps the window, sorts newest first and caps the count", () => {
    const items = planItems([e("c", 20), e("a", 1), e("old", 40), e("b", 5), { url: "https://www.youtube.com/watch?v=n", id: "n" }], {
      ...base,
      maxVideos: 2,
    });
    expect(items.map((i) => [i.title, i.status])).toEqual([["a", "pending"], ["b", "pending"]]);
  });

  it("skips videos over the plan length and stops at the monthly allowance", () => {
    const items = planItems([e("a", 1), e("long", 2, 3600), e("b", 3), e("c", 4)], { ...base, allowance: 2 });
    expect(items.map((i) => [i.title, i.status, i.errorCode ?? null])).toEqual([
      ["a", "pending", null],
      ["long", "skipped", "TOO_LONG"],
      ["b", "pending", null],
      ["c", "skipped", "QUOTA"],
    ]);
    expect(items[1].error).toBe("60 min: longer than the Free plan allows (10 min).");
  });

  it("keeps only videos on the profile's own platform", () => {
    const items = planItems([e("abcdef", 1), e("tt", 2, 60, "https://www.tiktok.com/@a/video/123")], { ...base, hosts: ["youtube.com", "youtu.be"] });
    expect(items.map((i) => i.title)).toEqual(["abcdef"]);
    expect(planItems([e("abcdef", 1)], { ...base, hosts: [] })).toEqual([]);
  });

  it("drops duplicates and links to unsupported or private hosts", () => {
    const items = planItems(
      [e("abcdef", 1), e("dup", 1, 60, "https://youtu.be/abcdef"), e("x", 2, 60, "https://evil.example/x"), e("p", 3, 60, "http://10.0.0.1/v")],
      base,
    );
    expect(items.map((i) => i.title)).toEqual(["abcdef"]);
  });
});

describe("planLinks", () => {
  it("normalizes, removes duplicates and checks sites", () => {
    const items = planLinks([
      "https://www.instagram.com/reel/ABC/?igsh=x",
      "instagram.com/reel/ABC",
      "https://youtu.be/dQw4w9WgXcQ",
    ]);
    expect(items.map((i) => i.url)).toEqual(["https://www.instagram.com/reel/ABC/", "https://youtu.be/dQw4w9WgXcQ"]);
    expect(code(() => planLinks([]))).toMatch(/^BAD_URL/);
    expect(code(() => planLinks(Array(51).fill("https://youtu.be/x")))).toMatch(/at most 50/);
    expect(code(() => planLinks(["https://example.com/v"]))).toMatch(/^UNSUPPORTED/);
  });
});

describe("dispatcher routing", () => {
  it("sends list jobs only to nodes that announce the feature", () => {
    expect(canRun({}, { kind: "list" })).toBe(false);
    expect(canRun({ features: [] }, { kind: "list" })).toBe(false);
    expect(canRun({ features: ["list"] }, { kind: "list" })).toBe(true);
    expect(canRun({}, {})).toBe(true);
    expect(canRun({}, { kind: "video" })).toBe(true);
    expect(canRun({}, undefined)).toBe(true);
  });
});
