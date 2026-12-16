import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GUIDES, homeJsonLd, seoPage } from "../../src/seo";

const html = readFileSync(new URL("../../../design/landing/index.html", import.meta.url), "utf8");

function homeGraph() {
  return JSON.parse(homeJsonLd(html).replace(/^<script[^>]*>|<\/script>$/g, ""))["@graph"];
}

describe("search and AI-answer files", () => {
  it("robots.txt keeps app paths out and points to the sitemap", async () => {
    const t = await seoPage("/robots.txt").text();
    expect(t).toContain("Sitemap: https://clerk.discomp.cloud/sitemap.xml");
    for (const p of ["/app", "/account", "/admin", "/mcp", "/api/"]) expect(t).toContain(`Disallow: ${p}`);
    expect(t).not.toContain("ai-train");
  });
  it("allows only the public organization logo under /app in both crawler groups", async () => {
    const logo = new URL(homeGraph().find((n) => n["@type"] === "Organization").logo);
    expect(logo.href).toBe("https://clerk.discomp.cloud/app/icon-512.png");
    const robots = await seoPage("/robots.txt").text();
    const groups = robots.split("\n\n").filter((group) => group.includes("User-agent:"));
    expect(groups).toHaveLength(2);
    for (const group of groups) {
      const lines = group.split("\n");
      expect(lines).toContain("Disallow: /app");
      expect(lines.filter((line) => line.startsWith("Allow: /app"))).toEqual([`Allow: ${logo.pathname}$`]);
    }
  });
  it("sitemap lists the home page and every guide", async () => {
    const t = await seoPage("/sitemap.xml").text();
    expect(t).toContain("<loc>https://clerk.discomp.cloud/</loc>");
    for (const g of GUIDES) expect(t).toContain(`/guides/${g.slug}</loc>`);
  });
  it("llms.txt names the connector URL", async () => {
    expect(await seoPage("/llms.txt").text()).toContain("https://clerk.discomp.cloud/mcp");
  });
  it("home JSON-LD parses and its FAQ matches the page", () => {
    const faq = homeGraph().find((n) => n["@type"] === "FAQPage");
    expect(faq.mainEntity).toHaveLength([...html.matchAll(/<details[^>]*><summary>/g)].length);
    expect(html).toContain("<!--JSONLD-->");
  });
  it("each guide has its own canonical, description and h1", async () => {
    for (const g of GUIDES) {
      const t = await seoPage(`/guides/${g.slug}`).text();
      expect(t).toContain(`<link rel="canonical" href="https://clerk.discomp.cloud/guides/${g.slug}">`);
      expect(t).toContain('<meta name="description"');
      expect(t.match(/<h1>/g)).toHaveLength(1);
      expect(g.description.length).toBeLessThanOrEqual(160);
    }
    expect(seoPage("/guides/nope")).toBeNull();
  });
});
