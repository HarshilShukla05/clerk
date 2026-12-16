/**
 * Search and AI-answer files: robots.txt, sitemap.xml, llms.txt, the home page's JSON-LD and
 * the short guide pages that answer the searches Clerk should win.
 * The site config for the daily audit lives in the kit repo (components/seo/sites/clerk.discomp.cloud.json).
 */
import { CSS, esc } from "./pages";

export const SITE = "https://clerk.discomp.cloud";
/** Bump when a page's text changes, so sitemap lastmod stays honest. */
const UPDATED = "2026-12-16";
const REEL_SLUG = "instagram-reel-transcript";
const MCP_URL = `${SITE}/mcp`;

/** Paths that are for signed-in people or apps, not for search. */
const PRIVATE = ["/app", "/account", "/admin", "/authorize", "/login", "/api/", "/mcp", "/oauth/", "/auth/"];

const ORG = {
  "@id": `${SITE}/#organization`,
  "@type": "Organization",
  name: "Clerk",
  alternateName: ["Clerk for Claude"],
  url: `${SITE}/`,
  logo: `${SITE}/app/icon-512.png`,
  image: `${SITE}/og.png`,
  description:
    "Clerk turns public video links into transcripts you can copy in your browser or use in Claude.",
  founder: {
    "@type": "Person",
    name: "Harshil Shukla",
    jobTitle: "Founder",
    url: "https://harshil.discomp.cloud/",
    sameAs: ["https://github.com/HarshilShukla05", "https://www.linkedin.com/in/harshil-shukla-775a44229/"],
  },
};

const APP = {
  "@id": `${SITE}/#software`,
  "@type": ["SoftwareApplication", "WebApplication"],
  name: "Clerk",
  url: `${SITE}/`,
  applicationCategory: "UtilitiesApplication",
  operatingSystem: "Web",
  description:
    "Paste an Instagram Reel, YouTube, X or LinkedIn video link to get a transcript in your browser or through the Clerk connector for Claude.",
  featureList: [
    "Transcripts of Instagram reels, YouTube Shorts and videos, X videos, LinkedIn videos and Apple Podcasts episodes",
    "Captions when the video has them, speech-to-text when it doesn't",
    "Works in Claude as a custom connector and in Claude Code",
    "Videos someone already asked for come back instantly",
  ],
  offers: { "@type": "Offer", name: "Free", price: "0", priceCurrency: "USD", description: "25 transcripts a month, videos up to 10 minutes" },
  publisher: { "@id": `${SITE}/#organization` },
  image: `${SITE}/og.png`,
};

const text = (h: string) =>
  h
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

/** JSON-LD for the home page. The FAQ is read from the page itself, so the two never differ. */
export function homeJsonLd(html: string): string {
  const faq = [...html.matchAll(/<details[^>]*><summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p><\/details>/g)].map((m) => ({
    "@type": "Question",
    name: text(m[1]),
    acceptedAnswer: { "@type": "Answer", text: text(m[2]) },
  }));
  const graph = [
    ORG,
    { "@id": `${SITE}/#website`, "@type": "WebSite", name: "Clerk", url: `${SITE}/`, publisher: { "@id": `${SITE}/#organization` } },
    APP,
    { "@id": `${SITE}/#faq`, "@type": "FAQPage", mainEntity: faq },
  ];
  return ldScript({ "@context": "https://schema.org", "@graph": graph });
}

/** `<` is escaped so text inside JSON can never close the script element. */
const ldScript = (v: unknown) => `<script type="application/ld+json">${JSON.stringify(v).replace(/</g, "\\u003c")}</script>`;

type Guide = {
  slug: string;
  title: string;
  h1: string;
  description: string;
  answer: string;
  steps: string[];
  faq: [string, string][];
};

const ADD_STEPS = [
  `In Claude, open Settings, then Connectors, then Add custom connector, and paste <code>${MCP_URL}</code>.`,
  "Press Connect and sign in with Google. You do this once.",
];

export const GUIDES: Guide[] = [
  {
    slug: REEL_SLUG,
    title: "Instagram Reel Transcript Generator",
    h1: "Instagram Reel Transcript Generator",
    description:
      "Paste a public Instagram Reel link and copy the spoken words as text. Sign in with Google for 25 free transcripts a month. No Claude account needed.",
    answer:
      "Paste a public Instagram Reel link to turn the spoken words into text you can copy. Clerk uses captions when available and transcribes the audio when they’re missing.",
    steps: [
      "Open the Reel in Instagram. Tap <b>Share</b>, then <b>Copy link</b>.",
      "Paste the link above and select <b>Get transcript</b>. If Clerk asks you to sign in, use Google, then select <b>Get text</b>. Clerk keeps your link during sign-in.",
      "Read the transcript in Clerk. If your browser blocks automatic copying, select <b>Copy</b> or select the text manually.",
    ],
    faq: [
      ["Do I need Claude?", `No. You can use Clerk directly in your browser. If you prefer to work in a chat, <a href="/#connect">connect Clerk to Claude</a> and paste the Reel link there.`],
      ["Can I transcribe a private Reel?", "No. Clerk needs a public link. If Instagram requires a login to play the Reel, Clerk may be unable to read it."],
      ["Will I get the text shown on screen?", "Clerk returns speech or captions. It does not read words printed on the video. A music-only Reel may have no words to transcribe."],
      ["How long can the Reel be?", "The free plan covers videos up to 10 minutes long."],
    ],
  },
  {
    slug: "youtube-shorts-transcript",
    title: "Get the transcript of a YouTube Short or video in Claude",
    h1: "How to get the transcript of a YouTube Short",
    description:
      "Paste a YouTube Short or video link into Claude and get the full transcript in seconds, even when the Short has no captions. 25 free a month.",
    answer:
      "Add Clerk to Claude once, then paste the Short's link into a chat. Clerk uses YouTube's captions when the video has them and runs speech-to-text when it doesn't, which is common for Shorts. Claude then has every word and can summarize, quote or work from it.",
    steps: [...ADD_STEPS, "Copy the link of the Short or video (Share, then Copy link).", "Paste it into a Claude chat and ask for the transcript or a summary."],
    faq: [
      ["Does it work on long YouTube videos too?", "Yes. On the free plan, videos up to 10 minutes; longer videos are planned for Pro."],
      ["What if the Short has no captions?", "Clerk runs speech-to-text on the audio, so you still get the words."],
      ["How fast is it?", "Usually 10 to 20 seconds. A video someone already asked for comes back instantly."],
    ],
  },
  {
    slug: "x-video-transcript",
    title: "Get the transcript of an X (Twitter) video in Claude",
    h1: "How to get the transcript of an X (Twitter) video",
    description:
      "Paste an X or Twitter video post link into Claude and get the full transcript in seconds with Clerk. Public posts only, 25 free a month.",
    answer:
      "Add Clerk to Claude once, then paste the link of the X post that has the video. Clerk gets the video's words, from captions or speech-to-text, and hands the transcript to Claude in the same chat.",
    steps: [...ADD_STEPS, "Copy the link of the post (Share, then Copy link).", "Paste it into a Claude chat and ask what the video says."],
    faq: [
      ["Do twitter.com links work?", "Yes. Links to public video posts on x.com and twitter.com both work."],
      ["Does it work for private accounts?", "No. Clerk reads public posts only."],
      ["Can I use it in Claude Code?", `Yes: <code>claude mcp add --transport http clerk ${MCP_URL}</code>`],
    ],
  },
  {
    slug: "give-a-video-to-claude",
    title: "How to give a video link to Claude as context",
    h1: "How to give a video to Claude",
    description:
      "Claude can't play a video link on its own. Add Clerk and Claude gets the full transcript of reels, Shorts, YouTube, X and LinkedIn videos as context.",
    answer:
      "Claude can't play a video from a link on its own. Add Clerk as a connector and paste the link: Clerk turns the video into its full transcript and hands it to Claude, so you can summarize it, ask about it or use it in your project in the same chat.",
    steps: [...ADD_STEPS, "Paste any public video link into a chat: an Instagram reel, a YouTube Short or video, an X or LinkedIn video, or an Apple Podcasts episode.", "Ask what you want: \"apply this tip to my code\", \"add this to my notes\" or \"turn it into a post in my voice\"."],
    faq: [
      ["Which sites work?", "Instagram, YouTube, X, LinkedIn and Apple Podcasts, plus Vimeo, Reddit, Loom, TED and more. TikTok is not available yet."],
      ["Does it work in Claude Code?", `Yes. Run <code>claude mcp add --transport http clerk ${MCP_URL}</code> once.`],
      ["What does it cost?", "Free covers 25 transcripts a month and videos up to 10 minutes. No card."],
    ],
  },
];

// Use the same POST as the app’s share target. The link stays out of the query string.
const reelForm = `<form class="card" method="post" action="/app/share" enctype="multipart/form-data">
<label for="reel"><b>Instagram Reel link</b></label>
<div class="row" style="margin:10px 0 14px">
<input id="reel" name="url" type="url" required maxlength="4000" autocomplete="off" spellcheck="false"
  placeholder="https://www.instagram.com/reel/…" aria-describedby="limits"
  style="flex:1 1 18rem;min-width:0;width:100%;padding:10px 12px;border:1px solid var(--mute);border-radius:8px;font:inherit;color:inherit;background:var(--bg)">
<button class="btn" style="flex:1 0 auto" type="submit">Get transcript</button>
</div>
<p class="mute" id="limits" style="font-size:14px;margin:0">Sign in with Google to get 25 free transcripts a month. Up to 10 minutes per video. No card required.</p>
</form>`;

const connectorCard = `<div class="card"><p style="margin-top:0"><b>Clerk's connector URL</b></p><p><code>${MCP_URL}</code></p><p class="mute" style="margin-bottom:0">25 free transcripts a month. No card. Nothing to install.</p></div>`;

function guidePage(g: Guide, action: string): string {
  const url = `${SITE}/guides/${g.slug}`;
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebPage", "@id": `${url}#page`, url, name: g.title, description: g.description, about: { "@id": `${SITE}/#software` }, isPartOf: { "@id": `${SITE}/#website` }, dateModified: UPDATED },
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "Clerk", item: `${SITE}/` },
        { "@type": "ListItem", position: 2, name: g.h1, item: url },
      ] },
      { "@type": "FAQPage", mainEntity: g.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: text(a) } })) },
      { ...APP, offers: APP.offers },
    ],
  };
  const others = GUIDES.filter((o) => o !== g)
    .map((o) => `<li><a href="/guides/${o.slug}">${esc(o.h1)}</a></li>`)
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(g.title)} | Clerk</title>
<meta name="description" content="${esc(g.description)}">
<link rel="canonical" href="${url}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<meta property="og:type" content="article"><meta property="og:site_name" content="Clerk">
<meta property="og:title" content="${esc(g.title)}"><meta property="og:description" content="${esc(g.description)}">
<meta property="og:url" content="${url}"><meta property="og:image" content="${SITE}/og.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(g.title)}">
<meta name="twitter:description" content="${esc(g.description)}"><meta name="twitter:image" content="${SITE}/og.png">
${ldScript(ld)}
<style>${CSS}</style></head><body><main>
<header><b><a href="/" style="color:inherit;text-decoration:none">Clerk</a></b><span><a href="/">Home</a></span></header>
<h1>${esc(g.h1)}</h1>
<p>${g.answer}</p>
${action}
<h2>How it works</h2>
<ol>${g.steps.map((s) => `<li>${s}</li>`).join("")}</ol>
<h2>Questions</h2>
${g.faq.map(([q, a]) => `<p><b>${esc(q)}</b><br>${a}</p>`).join("")}
<h2>More guides</h2>
<ul>${others}</ul>
<p class="mute"><a href="/">Clerk</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></p>
</main></body></html>`;
}

function robots(): string {
  const rules = ["Allow: /", ...PRIVATE.map((p) => `Disallow: ${p}`)].join("\n");
  const answer = ["Googlebot", "Bingbot", "OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User", "DuckAssistBot"];
  // ai-train is left out on purpose: allowing or blocking model training is the owner's call.
  return `User-agent: *\nContent-Signal: search=yes, ai-input=yes\n${rules}\n\n# Search and AI-answer crawlers: welcome\n${answer
    .map((a) => `User-agent: ${a}`)
    .join("\n")}\n${rules}\n\nSitemap: ${SITE}/sitemap.xml\n`;
}

function sitemap(): string {
  const paths = ["/", ...GUIDES.map((g) => `/guides/${g.slug}`), "/privacy", "/terms"];
  const urls = paths.map((p) => `  <url><loc>${SITE}${p}</loc><lastmod>${UPDATED}</lastmod></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function llms(): string {
  return `# Clerk

> Clerk turns a public video link (Instagram reel, YouTube Short or video, X video, LinkedIn video, Apple Podcasts episode) into a transcript. Paste a link in the Clerk web app or use the Claude connector.

- Connector URL: ${MCP_URL} (a remote MCP server with OAuth; sign in with Google)
- Add it in Claude: Settings > Connectors > Add custom connector, paste the URL, press Connect.
- Claude Code: \`claude mcp add --transport http clerk ${MCP_URL}\`
- How it works: Clerk uses the video's captions when they exist and speech-to-text when they don't. A video someone already asked for comes back instantly.
- Sites: Instagram, YouTube (Shorts and long videos), X, LinkedIn and Apple Podcasts; also Vimeo, Reddit, Snapchat, Pinterest, Twitch, Dailymotion, SoundCloud, Loom, Rumble, Bilibili, TED, Streamable, Kick, Bluesky and Facebook (Facebook often asks for a login). TikTok is not available yet. Public posts only.
- Price: Free, 25 transcripts a month, videos up to 10 minutes, no card. Pro (more transcripts, longer videos) is coming soon.
- Made by Harshil Shukla (https://harshil.discomp.cloud/).

## Guides

${GUIDES.map((g) => `- [${g.h1}](${SITE}/guides/${g.slug}): ${g.description}`).join("\n")}

## Pages

- [Home](${SITE}/): what Clerk does, set-up, pricing and FAQ
- [Privacy](${SITE}/privacy)
- [Terms](${SITE}/terms)
`;
}

const plain = (body: string, type: string) =>
  new Response(body, {
    headers: { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" },
  });

/** A response for a search file or guide page, or null when the path is not one. */
export function seoPage(path: string): Response | null {
  if (path === "/robots.txt") return plain(robots(), "text/plain");
  if (path === "/sitemap.xml") return plain(sitemap(), "application/xml");
  if (path === "/llms.txt") return plain(llms(), "text/plain");
  const m = path.match(/^\/guides\/([a-z-]+)\/?$/);
  const g = m && GUIDES.find((x) => x.slug === m[1]);
  if (g) {
    if (path.endsWith("/")) return Response.redirect(`${SITE}/guides/${g.slug}`, 301);
    const isReel = g.slug === REEL_SLUG;
    return new Response(guidePage(g, isReel ? reelForm : connectorCard), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action '${isReel ? "self" : "none"}'; frame-ancestors 'none'`,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Cache-Control": "public, max-age=300",
      },
    });
  }
  return null;
}
