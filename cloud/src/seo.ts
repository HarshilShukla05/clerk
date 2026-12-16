/**
 * Search and AI-answer files: robots.txt, sitemap.xml, llms.txt, the home page's JSON-LD and
 * the short guide pages that answer the searches Clerk should win.
 * The site config for the daily audit lives in the kit repo (components/seo/sites/clerk.discomp.cloud.json).
 */
import { CSS, esc, ICON_LINK, LOGO_PATH } from "./pages";

export const SITE = "https://clerk.discomp.cloud";
const MCP_URL = `${SITE}/mcp`;

/** Paths that are for signed-in people or apps, not for search. */
const PRIVATE = ["/app", "/account", "/admin", "/authorize", "/login", "/api/", "/mcp", "/oauth/", "/auth/"];

const ORG = {
  "@id": `${SITE}/#organization`,
  "@type": "Organization",
  name: "Clerk",
  alternateName: ["Clerk for Claude"],
  url: `${SITE}/`,
  logo: `${SITE}${LOGO_PATH}`,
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

const WEBSITE = {
  "@id": `${SITE}/#website`,
  "@type": "WebSite",
  name: ORG.name,
  alternateName: new URL(SITE).hostname,
  url: ORG.url,
  publisher: { "@id": ORG["@id"] },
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
    WEBSITE,
    APP,
    { "@id": `${SITE}/#faq`, "@type": "FAQPage", mainEntity: faq },
  ];
  return ldScript({ "@context": "https://schema.org", "@graph": graph });
}

/** `<` is escaped so text inside JSON can never close the script element. */
const ldScript = (v: unknown) => `<script type="application/ld+json">${JSON.stringify(v).replace(/</g, "\\u003c")}</script>`;

type TranscriptTool = { label: string; placeholder: string; heading: string };

type Guide = {
  tool?: TranscriptTool;
  updated?: string;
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

const SUBMIT = "Paste the link above and select <b>Get transcript</b>. If prompted, sign in with Google, then select <b>Get text</b>. Clerk keeps the link during sign-in.";
const COPY = "Paste the transcript into your notes. If your browser blocks automatic copying, tap <b>Copy</b> or select the text manually.";

export const GUIDES: Guide[] = [
  {
    slug: "instagram-reel-transcript",
    updated: "2026-12-16",
    title: "Instagram Transcript: Convert Reels to Text",
    h1: "Instagram Reel to Text",
    description:
      "Paste a public Instagram Reel link and copy the transcript as plain text. No video download needed. Get 25 free transcripts a month with Google sign-in.",
    answer:
      "Turn a public Instagram Reel or video into a transcript from its link. Paste the link below, then copy the spoken words into Notes, Google Docs, or a chat. Clerk uses subtitles when available and transcribes the audio when they’re missing.",
    tool: {
      label: "Instagram Reel link",
      placeholder: "https://www.instagram.com/reel/…",
      heading: "How to copy an Instagram Reel transcript on iPhone or Android",
    },
    steps: [
      "Open the Reel in Instagram. Tap <b>Share</b>, then <b>Copy link</b>.",
      SUBMIT,
      COPY,
    ],
    faq: [
      ["What’s the difference between a Reel caption and a transcript?", "The caption is what the creator wrote under the post. The transcript is what they said. For example, a Reel caption might read “Weeknight pasta 🍝” while the text you copy reads “Save a cup of pasta water before you drain the pot.”"],
      ["Which Instagram video links can I paste?", "Copy the link to the individual public Reel or video post. If the share link fails, open the Reel in your browser and try its <code>instagram.com/reel/…</code> address. A profile or feed link doesn’t identify a single video."],
      ["How do I copy the text again?", 'Open <a href="/app">Clerk</a> in the same browser on the same device. If the Reel is in <b>Recent transcripts</b>, tap <b>Copy</b> next to it. You can skip submitting the link again.'],
      ["How can I save the transcript as a text file?", "Select <b>Copy</b> in Clerk. Paste the result into a plain-text editor and save it as a <code>.txt</code> file. You can also paste it directly into your notes."],
      ["Can I transcribe a private Reel?", "No. Clerk needs a public link. If Instagram requires a login to play the Reel, Clerk may be unable to read it."],
      ["Will I get the text shown on screen?", "Clerk returns speech or subtitles. It does not read words printed on the video. A music-only Reel may have no words to transcribe."],
      ["Do I need Claude?", 'No. Use Clerk in your browser or <a href="/#connect">connect Clerk to Claude</a> to ask questions about a Reel in chat.'],
    ],
  },
  {
    slug: "youtube-shorts-transcript",
    title: "YouTube Transcript Generator for Videos and Shorts",
    h1: "YouTube Transcript Generator",
    description:
      "Copy a YouTube transcript from a public video or Shorts link, even without captions. Sign in with Google for 25 free transcripts a month.",
    answer:
      "Turn speech from a YouTube video or Short into text you can copy. Paste the public link as it is, even if YouTube doesn’t show a transcript.",
    tool: {
      label: "YouTube video or Shorts link",
      placeholder: "https://www.youtube.com/shorts/…",
      heading: "How to get a YouTube Shorts transcript from a link",
    },
    steps: [
      "Select <b>Share</b> on the Short or video, then <b>Copy link</b>. A Shorts link works without changing it to a watch link.",
      SUBMIT,
      COPY,
    ],
    faq: [
      ["Where is the transcript on YouTube?", 'For videos with captions, open the video description and select <a href="https://support.google.com/youtube/answer/15930243">Show transcript</a>. Select a line to jump to that part of the video. Clerk copies the words without timestamps.'],
      ["What if the Short has no captions?", "Clerk uses speech recognition when captions are missing. The video must be public and have audible speech. Check names and numbers against the audio before quoting anyone."],
      ["Which YouTube links work?", "You can use a youtube.com/watch video link, a youtube.com/shorts link or a youtu.be share link. The free plan covers videos up to 10 minutes long."],
      ["Can I summarize a YouTube video in Claude?", '<a href="/#connect">Connect Clerk to Claude</a>, paste the video link into a chat and ask for a summary. You can use the transcript generator above without Claude.'],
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
const transcriptForm = (tool: TranscriptTool) => `<form class="card" method="post" action="/app/share" enctype="multipart/form-data">
<label for="video-url"><b>${esc(tool.label)}</b></label>
<div class="row" style="margin:10px 0 14px">
<input id="video-url" name="url" type="url" required maxlength="4000" autocomplete="off" spellcheck="false"
  placeholder="${esc(tool.placeholder)}" aria-describedby="limits"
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
      { "@type": "WebPage", "@id": `${url}#page`, url, name: g.title, description: g.description, about: { "@id": APP["@id"] }, isPartOf: { "@id": WEBSITE["@id"] }, dateModified: g.updated },
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "Clerk", item: `${SITE}/` },
        { "@type": "ListItem", position: 2, name: g.h1, item: url },
      ] },
      { "@type": "FAQPage", mainEntity: g.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: text(a) } })) },
      ORG,
      WEBSITE,
      APP,
    ],
  };
  const others = GUIDES.filter((o) => o !== g)
    .map((o) => `<li><a href="/guides/${o.slug}">${esc(o.h1)}</a></li>`)
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(g.title)} | Clerk</title>
<meta name="description" content="${esc(g.description)}">
<link rel="canonical" href="${url}">
${ICON_LINK}
<meta property="og:type" content="article"><meta property="og:site_name" content="Clerk">
<meta property="og:title" content="${esc(g.title)}"><meta property="og:description" content="${esc(g.description)}">
<meta property="og:url" content="${url}"><meta property="og:image" content="${SITE}/og.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(g.title)}">
<meta name="twitter:description" content="${esc(g.description)}"><meta name="twitter:image" content="${SITE}/og.png">
${ldScript(ld)}
<style>${CSS}
h3{font-size:1em;margin:1.25em 0 .25em}h3+p{margin-top:0}</style></head><body><main>
<header><b><a href="/" style="color:inherit;text-decoration:none">Clerk</a></b><span><a href="/">Home</a></span></header>
<h1>${esc(g.h1)}</h1>
<p>${g.answer}</p>
${action}
<h2>${esc(g.tool?.heading ?? "How it works")}</h2>
<ol>${g.steps.map((s) => `<li>${s}</li>`).join("")}</ol>
<h2>Questions</h2>
${g.faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${a}</p>`).join("")}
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
  const entry = (path: string, updated?: string) =>
    `  <url><loc>${SITE}${path}</loc>${updated ? `<lastmod>${updated}</lastmod>` : ""}</url>`;
  const urls = [entry("/"), ...GUIDES.map((g) => entry(`/guides/${g.slug}`, g.updated)), entry("/privacy"), entry("/terms")].join("\n");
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
    return new Response(guidePage(g, g.tool ? transcriptForm(g.tool) : connectorCard), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action '${g.tool ? "self" : "none"}'; frame-ancestors 'none'`,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Cache-Control": "public, max-age=300",
      },
    });
  }
  return null;
}
