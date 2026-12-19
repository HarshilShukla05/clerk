import landing from "../../design/landing/index.html";

// Keep the approved launch page usable as a standalone HTML file. Read its named
// sections once when the Worker starts, without importing its scripts into guides.
function section(name: string): string {
  const marker = `<!-- clerk:${name} -->`;
  const start = landing.indexOf(marker);
  const end = landing.indexOf("<!-- /clerk -->", start);
  if (start < 0 || end < 0) throw new Error(`Missing Clerk landing section: ${name}`);
  return landing.slice(start + marker.length, end);
}

const theme = section("theme");
const navigation = section("nav").replaceAll('href="#', 'href="/#');
const footer = section("footer");
export const comic = section("comic").replaceAll('src="peeps/', 'src="/peeps/');

const styles = `
::selection{background:var(--mark);color:var(--ink)}
:focus-visible{outline:3px solid var(--ink);outline-offset:5px}
footer :focus-visible{outline-color:var(--mark)}
a{text-underline-offset:.17em}
body:has(#video-url) nav .btn{background:var(--white);color:var(--ink);box-shadow:3px 3px 0 var(--ink)}
body:has(#video-url) nav .btn:active{box-shadow:none}
.hero{padding-block:clamp(26px,4vw,70px) clamp(54px,6vw,92px)}
.hero-copy h1{margin-top:0;text-wrap:balance}
.hero-copy h1 span{white-space:normal}
.hero-copy h1 .l2{font-size:clamp(26px,9cqw,68px);margin-top:.12em}
header.connector h1{font-size:clamp(30px,8.4cqw,62px)}
header.connector h1 .l2{font-size:inherit}
.hero-copy .sub{margin-bottom:24px}
.hero-copy label{font-weight:600;font-size:16px}
.hero-copy .copybox{max-width:none;margin-top:8px}
.hero-copy code{user-select:all;white-space:normal;overflow-wrap:anywhere}
.copybox input{flex:1;min-width:0;background:none;border:none;font:500 16px/1.5 var(--body);color:inherit;text-overflow:ellipsis;padding:7px 0}
.copybox input::placeholder{color:var(--mute);opacity:1}
.copybox:has(input:focus){box-shadow:5px 5px 0 var(--hot)}
.copybox input:focus{outline:2px solid var(--ink);outline-offset:2px;border-radius:4px}
.copybox .btn{justify-content:center;min-height:44px}
#limits p{margin:5px 0 0;color:var(--mute);font-size:14px}
.stage .spin{right:0}
.stage .frame.after{right:2%}
.paper .txt{min-height:0}
.paper .txt::after{display:none}
@media(max-width:560px){
  .hero .stage{margin-top:0}
  .hero-copy .sub{margin-bottom:18px}
}

section{padding:clamp(54px,6.5vw,98px) 0}
.instructions{border-block:var(--b);background:var(--paper2)}
.instructions h2{max-width:24ch;text-wrap:balance}
.steps{list-style:none;padding:0;margin-bottom:0}
.steps:has(:nth-child(4)){grid-template-columns:repeat(2,minmax(0,1fr))}
.step{padding:34px 26px 25px}
.step::before{left:20px;right:auto;top:-.46em;font-size:58px}
.step p{color:var(--ink);font-size:16px}
code{overflow-wrap:anywhere;font:500 .9em/1.4 var(--mono)}
summary h3{font:inherit;margin:0;letter-spacing:inherit}
.related{border-top:var(--b)}
.related .wrap{display:flex;flex-wrap:wrap;align-items:center;gap:20px 60px}
.related h2{margin:0;font-size:clamp(32px,4vw,54px)}
.related ul{flex:1 1 480px;display:flex;flex-wrap:wrap;gap:16px 32px;font-weight:600;list-style:none;margin:0;padding:0}
.related a:hover{background:var(--mark)}
.legal{max-width:760px;padding-block:clamp(48px,8vw,100px);min-height:55vh}
.legal h1{font-size:clamp(52px,8vw,86px)}
.legal p{font-size:clamp(17px,2vw,20px)}
@media(max-width:980px){
  .hero-copy{max-width:660px;margin-inline:auto;width:100%}
  .hero .stage{width:92%;max-width:410px}
  .steps,.steps:has(:nth-child(4)){grid-template-columns:1fr;gap:42px}
}
@container(max-width:480px){
  .hero-copy .copybox{flex-direction:column;align-items:stretch;gap:8px;padding:8px}
  .copybox input,.hero-copy .copybox code{padding:8px 5px;flex:auto;width:100%}
}
`;

// Only public content uses the landing page fonts. No script runs on these pages.
export function publicPage(head: string, body: string, action: "self" | "none"): Response {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#F3EEE4">
${head}${theme}<style>${styles}</style></head>
<body>${navigation}<main>${body}</main>${footer}</body></html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; base-uri 'none'; form-action '${action}'; frame-ancestors 'none'`,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "public, max-age=300",
    },
  });
}
