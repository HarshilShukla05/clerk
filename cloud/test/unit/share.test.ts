import { describe, expect, it } from "vitest";
import { extractUrl } from "../../src/api";
import { receiveShare } from "../../src/share";
import { hashKey, looksLikeKey, newKey } from "../../src/apikeys";

describe("extractUrl: what apps put in the share sheet", () => {
  it("Instagram: bare link with a share tracker", () => {
    expect(extractUrl("https://www.instagram.com/reel/DGx1AbC/?igsh=MWQ2b3V4")).toBe("https://www.instagram.com/reel/DGx1AbC/?igsh=MWQ2b3V4");
  });
  it("text with the link inside it", () => {
    expect(extractUrl("Check out this reel! https://www.instagram.com/reel/abc/ so good")).toBe("https://www.instagram.com/reel/abc/");
  });
  it("YouTube share text and a trailing period", () => {
    expect(extractUrl("Watch this: https://youtu.be/jNQXAC9IVRw?si=xyz.")).toBe("https://youtu.be/jNQXAC9IVRw?si=xyz");
  });
  it("X share", () => {
    expect(extractUrl("https://x.com/someone/status/1600009574919962625?s=46&t=abc")).toBe("https://x.com/someone/status/1600009574919962625?s=46&t=abc");
  });
  it("a link with no scheme", () => {
    expect(extractUrl("instagram.com/reel/abc123/")).toBe("instagram.com/reel/abc123/");
  });
  it("a link in brackets", () => {
    expect(extractUrl("(https://www.youtube.com/shorts/BGQWPY4IigY)")).toBe("https://www.youtube.com/shorts/BGQWPY4IigY");
  });
  it("nothing to find", () => {
    expect(extractUrl("just some words")).toBeNull();
    expect(extractUrl(undefined)).toBeNull();
    expect(extractUrl(42)).toBeNull();
  });
});

describe("API keys", () => {
  it("are clk_ plus 32 base32 characters and are unique", () => {
    const a = newKey();
    const b = newKey();
    expect(looksLikeKey(a)).toBe(true);
    expect(a).not.toBe(b);
    expect(looksLikeKey("clk_short")).toBe(false);
    expect(looksLikeKey("Bearer " + a)).toBe(false);
  });
  it("are stored as a SHA-256 hex hash, not as the key", async () => {
    const k = newKey();
    const h = await hashKey(k);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain(k.slice(4));
  });
});

describe("Android multipart launches", () => {
  const reel = "https://www.instagram.com/reel/ABC/?igsh=one&source=two";
  async function share(fields: Record<string, string | Blob>) {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) body.append(key, value);
    const response = await receiveShare(new Request("https://clerk.test/app/share", { method: "POST", body }));
    expect(response.status).toBe(303);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const url = new URL(response.headers.get("Location")!, "https://clerk.test");
    expect(url.origin + url.pathname + url.search).toBe("https://clerk.test/app/share");
    return new URLSearchParams(url.hash.slice(1)).get("url");
  }
  it("keeps an explicit URL ahead of links in captions and titles", async () => {
    expect(await share({ url: reel, text: "https://x.com/other", title: "https://x.com/third" })).toBe(reel);
    expect(await share({ text: "Reel\n" + reel, title: "Instagram" })).toBe(reel);
    expect(await share({ title: reel })).toBe(reel);
  });
  it("reads plain text, URI lists and HTML links without rendering markup", async () => {
    expect(await share({ link: new Blob([reel], { type: "text/plain" }) })).toBe(reel);
    expect(await share({ link: new Blob(["# https://example.org\r\n" + reel], { type: "text/uri-list" }) })).toBe(reel);
    expect(await share({ link: new Blob(['<a href="' + reel.replace("&", "&amp;") + '">Reel</a>'], { type: "text/html" }) })).toBe(reel);
  });
  it("drops unsupported files, oversized bodies and malformed forms", async () => {
    expect(await share({ link: new Blob([reel], { type: "image/jpeg" }) })).toBeNull();
    expect(await share({ text: reel + " ".repeat(65536) })).toBeNull();
    const invalid = new Request("https://clerk.test/app/share", { method: "POST", body: reel });
    expect((await receiveShare(invalid)).headers.get("Location")).toBe("/app/share");
  });
});
