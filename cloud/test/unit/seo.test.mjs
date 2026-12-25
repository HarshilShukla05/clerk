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
    for (const p of ["/app", "/account", "/own", "/admin", "/mcp", "/api/"]) expect(t).toContain(`Disallow: ${p}`);
    expect(t).not.toContain("ai-train");
  });
  it("shares a public favicon and site name without opening any app path", async () => {
    const logo = new URL(homeGraph().find((n) => n["@type"] === "Organization").logo);
    expect(logo.href).toBe("https://clerk.discomp.cloud/favicon.png");
    const site = homeGraph().find((n) => n["@type"] === "WebSite");
    expect(site).toMatchObject({ name: "Clerk", alternateName: logo.hostname, url: logo.origin + "/" });
    expect(html).toContain(`<meta property="og:site_name" content="${site.name}">`);
    const icon = `<link rel="icon" href="${logo.pathname}" type="image/png" sizes="512x512">`;
    expect(html).toContain(icon);
    for (const g of GUIDES) expect(await seoPage("/guides/" + g.slug).text()).toContain(icon);
    const robots = await seoPage("/robots.txt").text();
    const groups = robots.split("\n\n").filter((group) => group.includes("User-agent:"));
    expect(groups).toHaveLength(2);
    for (const group of groups) {
      const lines = group.split("\n");
      expect(lines).toContain("Disallow: /app");
      expect(lines).toContain("Allow: /");
      expect(lines.some((line) => line.startsWith("Allow: /app"))).toBe(false);
      for (const line of lines.filter((l) => l.startsWith("Disallow: "))) {
        expect(logo.pathname.startsWith(line.slice("Disallow: ".length))).toBe(false);
      }
    }
  });
  it("sitemap lists the home page and every guide", async () => {
    const t = await seoPage("/sitemap.xml").text();
    expect(t).toContain("<loc>https://clerk.discomp.cloud/</loc>");
    for (const g of GUIDES) expect(t).toContain(`/guides/${g.slug}</loc>`);
  });
  it("reports only known page modification dates and shares them with JSON-LD", async () => {
    const sitemap = await seoPage("/sitemap.xml").text();
    expect(sitemap).toContain("<loc>https://clerk.discomp.cloud/privacy</loc></url>");
    for (const guide of GUIDES) {
      const path = `/guides/${guide.slug}`;
      const body = await seoPage(path).text();
      const graph = JSON.parse(body.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1])["@graph"];
      const modified = graph.find(n => n["@type"] === "WebPage").dateModified;
      if (modified) {
        expect(sitemap).toContain(`${path}</loc><lastmod>${modified}</lastmod></url>`);
      } else {
        expect(sitemap).toContain(`${path}</loc></url>`);
      }
    }
    expect(sitemap).toContain("/guides/instagram-reel-transcript</loc><lastmod>");
  });
  it("llms.txt names the connector URL", async () => {
    expect(await seoPage("/llms.txt").text()).toContain("https://clerk.discomp.cloud/mcp");
  });
  it("home JSON-LD parses and its FAQ matches the page", () => {
    const faq = homeGraph().find((n) => n["@type"] === "FAQPage");
    expect(faq.mainEntity).toHaveLength([...html.matchAll(/<details[^>]*><summary>/g)].length);
    expect(html).toContain("<!--JSONLD-->");
  });
  it("links the software to its public source and separates local and hosted setup", async () => {
    const repo = "https://github.com/HarshilShukla05/clerk";
    const local = repo + "/blob/main/docs/local-server.md";
    const graph = homeGraph();
    expect(graph.find(n => n["@type"].includes("SoftwareApplication")).sameAs).toContain(repo);
    const faq = graph.find(n => n["@type"] === "FAQPage");
    const answer = faq.mainEntity.find(q => q.name === "Is Clerk open source?").acceptedAnswer.text;
    const visible = html.split("<summary>Is Clerk open source?</summary>")[1].split("</details>")[0];
    const listing = await seoPage("/llms.txt").text();
    for (const url of [repo, local]) {
      expect(visible).toContain(`href="${url}"`);
      expect(listing).toContain(`](${url})`);
    }
    for (const text of [answer, listing]) {
      expect(text).toContain("MIT");
      expect(text).toContain("without a Clerk account");
      expect(text).toContain("Google");
    }
  });
  it("offers Linux setup and explains the shared fallback without indexing the account flow", async () => {
    const plan = html.split('<div class="plan byo">')[1].split("</a>")[0];
    expect(plan).toContain('href="/own"');
    expect(plan).not.toContain("coming soon");
    const faq = homeGraph().find(n => n["@type"] === "FAQPage");
    const answer = faq.mainEntity.find(q => q.name.includes("own computer")).acceptedAnswer.text;
    for (const text of [answer, await seoPage("/llms.txt").text()]) {
      for (const detail of ["Linux", "Allow internet jobs", "CPU", "Discomp API key", "video length limit", "monthly limit"]) expect(text).toContain(detail);
    }
    const sitemap = await seoPage("/sitemap.xml").text();
    expect(sitemap).not.toContain("/own");
    expect(sitemap).toContain("https://clerk.discomp.cloud/</loc><lastmod>2026-12-24</lastmod>");
  });
  it("explains how to copy a Reel link and which account Clerk needs", async () => {
    const path = "/guides/instagram-reel-transcript";
    const body = await seoPage(path).text();
    const steps = body.match(/<ol class="steps">([\s\S]*?)<\/ol>/)[1].replace(/<[^>]+>/g, "");
    expect(steps).toContain("Copy link");
    expect(steps).toContain("address bar");
    const graph = JSON.parse(body.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1])["@graph"];
    const faq = graph.find(n => n["@type"] === "FAQPage");
    const signIn = faq.mainEntity.find(q => q.name === "Do I need an Instagram account?");
    expect(signIn.acceptedAnswer.text).toContain("Google");
    expect(signIn.acceptedAnswer.text).toContain("private");
    const listing = await seoPage("/llms.txt").text();
    expect(listing).toContain(`[Instagram Reel Transcript Generator](https://clerk.discomp.cloud${path})`);
  });
  it.each([
    ["instagram-reel-transcript", "Instagram Reel Transcript Generator", "Instagram Reel link"],
    ["youtube-shorts-transcript", "YouTube Transcript Generator for Videos and Shorts", "YouTube video or Shorts link"],
  ])("links to %s and keeps the public page and its metadata in sync", async (slug, title, label) => {
    const path = `/guides/${slug}`;
    const canonical = "https://clerk.discomp.cloud" + path;
    expect(html).toContain(`href="${path}"`);
    const response = seoPage(path);
    const body = await response.text();
    expect(response.headers.get("Content-Security-Policy")).toContain("form-action 'self';");
    expect(body).toContain(`<title>${title} | Clerk</title>`);
    expect(body).toContain(`<meta property="og:title" content="${title}">`);
    expect(body).toContain('method="post" action="/app/share" enctype="multipart/form-data"');
    expect(body).toContain(label);
    expect(body).toContain("Sign in with Google");
    expect(body).toContain("25 free transcripts");
    expect(body).toContain("10 minutes");
    expect(body).toContain(`rel="canonical" href="${canonical}"`);
    const graph = JSON.parse(body.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1])["@graph"];
    const page = graph.find(n => n["@type"] === "WebPage");
    expect(page).toMatchObject({ url: canonical, name: title });
    const ids = graph.map(n => n["@id"]);
    for (const ref of [page.about, page.isPartOf, graph.find(n => n["@type"].includes("SoftwareApplication")).publisher]) {
      expect(ids).toContain(ref["@id"]);
    }
    const faq = graph.find(n => n["@type"] === "FAQPage");
    expect(faq.mainEntity.length).toBeGreaterThan(0);
    for (const q of faq.mainEntity) {
      expect(body).toContain(`<h3>${q.name}</h3>`);
      expect(body.replace(/<[^>]+>/g, "")).toContain(q.acceptedAnswer.text);
    }
  });
  it("connects both tools to the summary guide and keeps phone setup private", async () => {
    const sitemap = await seoPage("/sitemap.xml").text();
    expect(sitemap).not.toContain("clerk.discomp.cloud/app");
    const guide = await seoPage("/guides/give-a-video-to-claude").text();
    const intro = guide.match(/<p class="sub">(.*?)<\/p>/)[1];
    for (const slug of ["instagram-reel-transcript", "youtube-shorts-transcript"]) {
      const body = await seoPage("/guides/" + slug).text();
      expect(body).toContain('href="/guides/give-a-video-to-claude"');
      expect(body).toContain('href="/app/ios"');
      expect(intro).toContain('href="/guides/' + slug + '"');
    }
  });
  it("distinguishes transcript summaries from video analysis and keeps setup consistent", async () => {
    const guide = await seoPage("/guides/give-a-video-to-claude").text();
    expect(guide).toContain("no video frames");
    for (const page of [html, guide, await seoPage("/guides/x-video-transcript").text(), await seoPage("/llms.txt").text()]) {
      const copy = page.replace(/<[^>]+>/g, "");
      expect(copy).toMatch(/Connectors.{0,20}Add.{0,15}Custom.{0,15}Web/);
      expect(copy).toContain("https://clerk.discomp.cloud/mcp");
    }
  });
  it("keeps form submissions disabled on connector guides", async () => {
    for (const slug of ["x-video-transcript", "give-a-video-to-claude"]) {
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
