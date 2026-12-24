/**
 * Search and AI-answer files: robots.txt, sitemap.xml, llms.txt, the home page's JSON-LD and
 * the short guide pages that answer the searches Clerk should win.
 * The site config for the daily audit lives in the kit repo (components/seo/sites/clerk.discomp.cloud.json).
 */
import { comic, publicPage } from "./public-design";
import { esc, ICON_LINK, LOGO_PATH } from "./pages";

export const SITE = "https://clerk.discomp.cloud";
const REPOSITORY = "https://github.com/HarshilShukla05/clerk";
const MCP_URL = `${SITE}/mcp`;

/** Paths that are for signed-in people or apps, not for search. */
const PRIVATE = ["/app", "/account", "/own", "/admin", "/authorize", "/login", "/api/", "/mcp", "/oauth/", "/auth/"];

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
  sameAs: [REPOSITORY],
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
  h1: [string, string];
  description: string;
  answer: string;
  steps: string[];
  faq: [string, string][];
};

const ADD_STEPS = [
  `In Claude, open Settings, then Connectors, then Add custom connector, and paste <code>${MCP_URL}</code>.`,
  "Press Connect and sign in with Google. You do this once.",
];

const SUBMIT = "Paste the link and select <b>Get transcript</b>. If prompted, sign in with Google, then confirm your saved link with the same button.";
const COPY = "Clerk copies the transcript to your clipboard. If your browser blocks this, tap <b>Copy</b> or select the text manually. Paste it into your notes.";

export const GUIDES: Guide[] = [
  {
    slug: "instagram-reel-transcript",
    updated: "2026-12-21",
    title: "Instagram Reel Transcript Generator",
    h1: ["Instagram Reel", "Transcript Generator"],
    description:
      "Paste a public Instagram Reel link and copy the transcript as plain text. No video download needed. Get 25 free transcripts a month with Google sign-in.",
    answer:
      "Paste a public Instagram Reel or video link to turn speech into text. Copy the transcript into your notes or a chat.",
    tool: {
      label: "Instagram Reel link",
      placeholder: "https://www.instagram.com/reel/…",
      heading: "How to copy an Instagram Reel transcript from a link",
    },
    steps: [
      "Open the Reel. On iPhone or Android, tap <b>Share</b>, then <b>Copy link</b>. On a computer, copy the link from your browser’s address bar.",
      SUBMIT,
      COPY,
    ],
    faq: [
      ["What’s the difference between a Reel caption and a transcript?", "The caption is what the creator wrote under the post. The transcript is what they said. For example, a Reel caption might read “Weeknight pasta 🍝” while the text you copy reads “Save a cup of pasta water before you drain the pot.”"],
      ["Which Instagram video links can I paste?", "Copy the link to the individual public Reel or video post. If the share link fails, open the Reel in your browser and try its <code>instagram.com/reel/…</code> address. A profile or feed link doesn’t identify a single video."],
      ["How do I copy the text again?", 'Open <a href="/app">Clerk</a> in the same browser on the same device. If the Reel is in <b>Recent transcripts</b>, tap <b>Copy</b> next to it. You can skip submitting the link again.'],
      ["How can I save the transcript as a text file?", "Select <b>Copy</b> in Clerk. Paste the result into a plain-text editor and save it as a <code>.txt</code> file. You can also paste it directly into your notes."],
      ["Can I get an Instagram video transcript without subtitles?", "Yes. Clerk uses subtitles when available. If they’re missing, Clerk transcribes the audio. You need a public video with audible speech."],
      ["Do I need an Instagram account?", "Sign in to Clerk with Google. You don’t need to connect an Instagram account. Clerk can’t transcribe private Reels and may be unable to read a link that requires an Instagram login."],
      ["Will I get the text shown on screen?", "Clerk returns speech or subtitles. It does not read words printed on the video. A music-only Reel may have no words to transcribe."],
      ["Do I need Claude?", 'No. Use Clerk in your browser or <a href="/#connect">connect Clerk to Claude</a> to ask questions about a Reel in chat.'],
    ],
  },
  {
    slug: "youtube-shorts-transcript",
    title: "YouTube Transcript Generator for Videos and Shorts",
    h1: ["YouTube", "Transcript Generator"],
    description:
      "Copy a YouTube transcript from a public video or Shorts link, even without captions. Sign in with Google for 25 free transcripts a month.",
    answer:
      "Paste a public YouTube video or Shorts link and copy the transcript as plain text. Clerk can transcribe speech even when captions are missing.",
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
    h1: ["X video", "Transcripts"],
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
    h1: ["Transcripts", "in Claude"],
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
const transcriptForm = (tool: TranscriptTool) => `<form method="post" action="/app/share" enctype="multipart/form-data">
<label for="video-url">${esc(tool.label)}</label>
<div class="copybox">
<input id="video-url" name="url" type="url" autocapitalize="off" required maxlength="4000" autocomplete="off" spellcheck="false"
  placeholder="${esc(tool.placeholder)}" aria-describedby="limits">
<button class="btn" type="submit">Get transcript</button>
</div>
<div id="limits">
  <div class="under"><span><b>25 free transcripts</b> a month</span><span>Up to <b>10 minutes</b> per video</span></div>
  <p>Sign in with Google. No card required.</p>
</div>
</form>`;

const connectorCard = `<b>Clerk’s connector URL</b>
<div class="copybox"><code>${MCP_URL}</code><a class="btn" href="/#connect">Set up Clerk</a></div>
<div class="under"><span><b>25 free transcripts</b> a month</span><span>No card</span><span>Nothing to install</span></div>`;

function guidePage(g: Guide): Response {
  const url = `${SITE}/guides/${g.slug}`;
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebPage", "@id": `${url}#page`, url, name: g.title, description: g.description, about: { "@id": APP["@id"] }, isPartOf: { "@id": WEBSITE["@id"] }, dateModified: g.updated },
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "Clerk", item: `${SITE}/` },
        { "@type": "ListItem", position: 2, name: g.h1.join(" "), item: url },
      ] },
      { "@type": "FAQPage", mainEntity: g.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: text(a) } })) },
      ORG,
      WEBSITE,
      APP,
    ],
  };
  const others = GUIDES.filter((o) => o !== g)
    .map((o) => `<li><a href="/guides/${o.slug}">${esc(o.h1.join(" "))}</a></li>`)
    .join("");
  const head = `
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
${ldScript(ld)}`;
  const body = `
<header class="hero${g.tool ? "" : " connector"}"><div class="wrap">
  <div class="hero-copy">
    <h1><span class="l1">${esc(g.h1[0])}</span> <span class="l2">${esc(g.h1[1])}</span></h1>
    <p class="sub">${g.answer}</p>
    ${g.tool ? transcriptForm(g.tool) : connectorCard}
  </div>
  ${comic}
</div></header>
<section class="instructions"><div class="wrap">
  <h2>${esc(g.tool?.heading ?? "How it works")}</h2>
  <ol class="steps">${g.steps.map(s => `<li class="step"><p>${s}</p></li>`).join("")}</ol>
</div></section>
<section class="faq"><div class="wrap">
  <h2>Questions<span class="mark">?</span></h2>
  <div>${g.faq.map(([q, a], i) => `<details${i === 0 ? " open" : ""}><summary><h3>${esc(q)}</h3></summary><p>${a}</p></details>`).join("")}</div>
</div></section>
<section class="related"><div class="wrap">
  <h2>More guides</h2>
  <ul>${others}</ul>
</div></section>`;
  return publicPage(head, body, g.tool ? "self" : "none");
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
  const urls = [entry("/", "2026-12-24"), ...GUIDES.map((g) => entry(`/guides/${g.slug}`, g.updated)), entry("/privacy"), entry("/terms")].join("\n");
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
- Hosted plan: Free with Google sign-in, 25 transcripts a month, videos up to 10 minutes, no card. Pro (more transcripts, longer videos) is coming soon.
- Local setup: [Clerk source code on GitHub](${REPOSITORY}) (MIT license). [Run Clerk locally](${REPOSITORY}/blob/main/docs/local-server.md) from the command line or an MCP client without a Clerk account.
- Your machine (hosted): Sign in to Clerk and Discomp with the same Google account to transcribe videos on your own Linux computer. Turn on “Allow internet jobs” and connect a Discomp API key. Discomp jobs use the CPU. Macs and GPUs are not supported yet. Jobs on your machine have no monthly cap. Your plan’s video length limit applies. Shared fallback jobs count toward your monthly limit.
- Made by Harshil Shukla (https://harshil.discomp.cloud/).

## Guides

${GUIDES.map((g) => `- [${g.h1.join(" ")}](${SITE}/guides/${g.slug}): ${g.description}`).join("\n")}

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
    return guidePage(g);
  }
  return null;
}
