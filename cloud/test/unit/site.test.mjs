import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dir = new URL("../../../design/landing/", import.meta.url);
const html = readFileSync(new URL("index.html", dir), "utf8");
const headers = readFileSync(new URL("_headers", dir), "utf8");

describe("landing page", () => {
  it("the CSP allows exactly the page's inline script (else the page JS stops working)", () => {
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(scripts).toHaveLength(1);
    const hash = createHash("sha256").update(scripts[0]).digest("base64");
    expect(headers).toContain(`'sha256-${hash}'`);
  });
  it("has the launch head tags", () => {
    for (const s of ['rel="canonical"', 'property="og:image"', 'name="twitter:card"', 'rel="icon"']) expect(html).toContain(s);
  });
});
