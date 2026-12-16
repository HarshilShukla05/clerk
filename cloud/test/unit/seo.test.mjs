import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GUIDES, homeJsonLd, seoPage } from "../../src/seo";

const html = readFileSync(new URL("../../../design/landing/index.html", import.meta.url), "utf8");

describe("search and AI-answer files", () => {
  it("robots.txt keeps app paths out and points to the sitemap", async () => {
    const t = await seoPage("/robots.txt").text();
    expect(t).toContain("Sitemap: https://clerk.discomp.cloud/sitemap.xml");
    for (const p of ["/app", "/account", "/admin", "/mcp", "/api/"]) expect(t).toContain(`Disallow: ${p}`);
    expect(t).not.toContain("ai-train");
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
    const ld = homeJsonLd(html);
    const json = JSON.parse(ld.replace(/^<script[^>]*>|<\/script>$/g, ""));
    const faq = json["@graph"].find((n) => n["@type"] === "FAQPage");
    expect(faq.mainEntity).toHaveLength([...html.matchAll(/<details[^>]*><summary>/g)].length);
    expect(html).toContain("<!--JSONLD-->");
  });
  it("links to the Reel tool from the homepage and keeps the guide canonical", async () => {
    const path = "/guides/instagram-reel-transcript";
    expect(html).toContain(`href="${path}"`);
    const response = seoPage(path);
    const body = await response.text();
    expect(response.headers.get("Content-Security-Policy")).toContain("form-action 'self';");
    expect(body).toContain("<title>Instagram Reel Transcript Generator | Clerk</title>");
    expect(body).toContain('action="/app/share"');
    expect(body).toContain("Sign in with Google");
    expect(body).toContain("25 free transcripts");
    expect(body).toContain("10 minutes");
    expect(body).toContain(`rel="canonical" href="https://clerk.discomp.cloud${path}"`);
  });
  it("keeps form submissions disabled on connector guides", async () => {
    for (const slug of ["youtube-shorts-transcript", "x-video-transcript", "give-a-video-to-claude"]) {
      const response = seoPage(`/guides/${slug}`);
      expect(response.headers.get("Content-Security-Policy")).toContain("form-action 'none';");
      expect(await response.text()).not.toContain("<form");
    }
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
