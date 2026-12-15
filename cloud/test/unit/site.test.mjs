import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync(new URL("../../../design/landing/index.html", import.meta.url), "utf8");

describe("landing page", () => {
  it("has exactly one inline script (the Worker allows it by hash, see src/site.ts)", () => {
    expect([...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]).toHaveLength(1);
    expect(html).not.toMatch(/<script[^>]+src=/);
  });
  it("has the launch head tags", () => {
    for (const s of ['rel="canonical"', 'property="og:image"', 'name="twitter:card"', 'rel="icon"']) expect(html).toContain(s);
  });
  it("names only peeps the Worker serves", () => {
    const served = ["cook", "creator", "dev", "gym", "host", "student", "mo-hero", "mo-paste", "mo-scroll", "mo-stuck", "mo-wait", "mo-win"];
    for (const m of html.matchAll(/peeps\/([a-z-]+)\.svg/g)) expect(served).toContain(m[1]);
  });
});
