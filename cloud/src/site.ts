/**
 * The static launch page (design/landing), bundled into the Worker.
 * Static-asset uploads do not work through this project's deploy proxy, and bundling also
 * lets the Worker compute the CSP hash of the page's one inline script, so they never drift.
 */
import html from "../../design/landing/index.html";
import logo from "../assets/icon-512.png";
import { LOGO_PATH } from "./pages";
import favicon from "../../design/landing/favicon.svg";
import og from "../../design/landing/og.png";
import cook from "../../design/landing/peeps/cook.svg";
import creator from "../../design/landing/peeps/creator.svg";
import dev from "../../design/landing/peeps/dev.svg";
import gym from "../../design/landing/peeps/gym.svg";
import host from "../../design/landing/peeps/host.svg";
import moHero from "../../design/landing/peeps/mo-hero.svg";
import moPaste from "../../design/landing/peeps/mo-paste.svg";
import moScroll from "../../design/landing/peeps/mo-scroll.svg";
import moStuck from "../../design/landing/peeps/mo-stuck.svg";
import moWait from "../../design/landing/peeps/mo-wait.svg";
import moWin from "../../design/landing/peeps/mo-win.svg";
import student from "../../design/landing/peeps/student.svg";
import { homeJsonLd, seoPage } from "./seo";

/** The page with its JSON-LD in place (the FAQ is read from the page, see src/seo.ts). */
const page = html.replace("<!--JSONLD-->", homeJsonLd(html));

const PEEPS: Record<string, string> = {
  cook, creator, dev, gym, host, student,
  "mo-hero": moHero, "mo-paste": moPaste, "mo-scroll": moScroll, "mo-stuck": moStuck, "mo-wait": moWait, "mo-win": moWin,
};

let csp = "";
async function pageCsp(): Promise<string> {
  if (!csp) {
    const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    const hashes = await Promise.all(
      scripts.map(async (s) => {
        const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
        return `'sha256-${btoa(String.fromCharCode(...new Uint8Array(d)))}'`;
      }),
    );
    csp =
      // static.cloudflareinsights.com: Cloudflare Web Analytics, which the zone injects (visitor counts, no cookies).
      `default-src 'none'; script-src ${hashes.join(" ")} https://static.cloudflareinsights.com; ` +
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; " +
      "connect-src 'self' https://cloudflareinsights.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
  }
  return csp;
}

const common = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin" };

/** A response for a site file, or null when the path is not one. */
export async function sitePage(path: string, method: string): Promise<Response | null> {
  if (method !== "GET" && method !== "HEAD") return null;
  if (path === "/" || path === "/index.html") {
    return new Response(page, {
      headers: {
        ...common,
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": await pageCsp(),
        "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
        "Cache-Control": "public, max-age=300",
      },
    });
  }
  const svg = (body: string, maxAge: number) =>
    new Response(body, { headers: { ...common, "Content-Type": "image/svg+xml", "Cache-Control": `public, max-age=${maxAge}` } });
  const seo = seoPage(path);
  if (seo) return seo;
  if (path === "/favicon.svg") return svg(favicon, 86400);
  const m = path.match(/^\/peeps\/([a-z-]+)\.svg$/);
  if (m && PEEPS[m[1]]) return svg(PEEPS[m[1]], 604800);
  if (path === "/favicon.ico") return new Response(null, { status: 301, headers: { Location: LOGO_PATH } });
  if (path === LOGO_PATH || path === "/og.png") {
    return new Response(path === LOGO_PATH ? logo : og, { headers: { ...common, "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" } });
  }
  return null;
}
