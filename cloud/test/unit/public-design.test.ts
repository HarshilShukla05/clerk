import { expect, it } from "vitest";
import { legal, message } from "../../src/pages";
import { GUIDES, seoPage } from "../../src/seo";

it("shares the landing theme, navigation and footer across the sitemap", async () => {
  const guides = GUIDES.map(g => seoPage("/guides/" + g.slug)!);
  for (const page of [...guides, legal("privacy"), legal("terms")]) {
    const html = await page.text();
    expect(html).toContain('aria-label="Clerk home"');
    expect(html).toContain('href="/#connect"');
    expect(html).not.toContain('href="#connect"');
    expect(html).toContain("Bricolage Grotesque");
    expect(html).toContain("<footer>");
    expect(html).not.toMatch(/<script(?! type="application\/ld\+json")/);
    const policy = page.headers.get("Content-Security-Policy");
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("font-src https://fonts.gstatic.com");
    expect(policy).not.toContain("script-src");
  }
  expect(message("Error", "Test").headers.get("Content-Security-Policy")).not.toContain("googleapis.com");
});

it("keeps the illustrated guides usable without the landing script", async () => {
  for (const guide of GUIDES) {
    const html = await seoPage("/guides/" + guide.slug)!.text();
    expect(html).toContain('src="/peeps/mo-win.svg"');
    expect(html).not.toContain('src="peeps/');
    expect(html.match(/<summary>/g)).toHaveLength(guide.faq.length);
    expect(html.match(/<li class="step">/g)).toHaveLength(guide.steps.length);
    expect(html).toContain('class="l2">' + guide.h1[1]);
    expect(html).toMatch(/id="typer">[^<]+<\/div>/);
  }
});
