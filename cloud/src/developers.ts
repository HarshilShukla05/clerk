import { esc } from "./pages";

export const COPY_SCRIPT = `for (const button of document.querySelectorAll(".snippet button")) {
  button.onclick = async () => {
    const code = button.previousElementSibling;
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = "Copied";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent = "Select & copy";
    }
    setTimeout(() => { button.textContent = "Copy"; }, 1800);
  };
}`;

export const DEV_CSS = `
main{max-width:780px}
header{margin-bottom:32px}
nav{display:flex;gap:22px;border-bottom:2px solid;margin-bottom:26px}
nav a{padding:8px 0;text-decoration:none;font-weight:700;color:var(--mute)}
nav a[aria-current]{color:var(--ink);box-shadow:inset 0 -5px var(--mark)}
h1{font-size:clamp(30px,6vw,44px)}
h2{font-size:21px;margin:26px 0 4px;letter-spacing:-.02em}
.snippet{position:relative;background:var(--ink);color:var(--white);border-radius:12px;margin:12px 0;padding:16px}
.snippet pre{font:14px/1.6 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;margin:0;padding-right:72px;user-select:all}
.snippet button{position:absolute;top:10px;right:10px;cursor:pointer;border:none;border-radius:7px;background:var(--mark);color:var(--ink);font-weight:bold;padding:8px 10px}
details{margin:20px 0;border-block:1px solid #14141440}
@media(max-width:530px){.snippet pre{padding:0 0 42px}.snippet button{top:auto;bottom:10px}}
`;

function snippet(text: string): string {
  return `<div class="snippet"><pre>${esc(text)}</pre><button type="button" aria-live="polite">Copy</button></div>`;
}

export function developerGuide(base: string, api: boolean) {
  const mcp = base + "/mcp";
  const nav = `<nav aria-label="Developer guides">
<a href="/developers"${api ? "" : ' aria-current="page"'}>AI agents</a>
<a href="/developers/api"${api ? ' aria-current="page"' : ""}>Transcript API</a>
</nav>`;
  if (!api) return nav + `
<h1>Connect your agent.</h1>
<p class="mute">Choose your client, add Clerk once and sign in with Google. Your agent uses OAuth, so you can skip API keys.</p>
<h2>Codex CLI</h2>
${snippet("codex mcp add clerk --url " + mcp)}
<p>If sign-in doesn’t start, run <code>codex mcp login clerk</code>.</p>
<h2>Claude Code</h2>
${snippet("claude mcp add --transport http clerk " + mcp)}
<p>Open <code>/mcp</code> in Claude Code, select Clerk and authenticate.</p>
<h2>Other MCP clients</h2>
<p>Use the following URL for a remote HTTP connector with OAuth.</p>
${snippet(mcp)}
<div class="card"><b>Check the connection</b><p>Ask “How many Clerk transcripts do I have left?” This checks your account without using a transcript. Then paste a public video link and ask for the transcript.</p></div>
<details><summary>Available tools</summary>
<p><code>account_status</code> returns your plan and remaining allowance.</p>
<p><code>get_transcript</code> takes a video URL and can include timestamps.</p>
<p><code>search_transcript</code> takes a URL and a search phrase and returns matching passages with times.</p>
<p><code>transcribe_profile</code> takes a YouTube channel or TikTok profile link and a number of days (up to 90), and transcribes the newest videos (up to 50).</p>
<p><code>transcribe_videos</code> takes up to 50 video links, for example Instagram reels copied from a profile.</p>
<p><code>get_batch_transcripts</code> reads the progress and results of a profile or multi-link request.</p></details>`;

  const auth = '-H "Authorization: Bearer $CLERK_API_KEY"';
  const command = [
    'curl -sS "' + base + '/api/transcript"',
    auth,
    '-H "Content-Type: application/json"',
    `-d '{"url":"https://youtu.be/jNQXAC9IVRw"}'`,
  ].join(" \\\n  ");
  return nav + `
<h1>Get a transcript over HTTP.</h1>
<p class="mute">Use a personal key for a server-side script or the <a href="/app/ios">iPhone Shortcut</a>.</p>
<h2>1. Create a key</h2>
<p>Open <a href="/account#keys">API keys in your account</a> and choose <b>Create key</b>. Save the key in your environment as <code>CLERK_API_KEY</code>. Keep it out of browser code and version control.</p>
<h2>2. Check access</h2>
${snippet('curl -sS "' + base + '/api/me" ' + auth)}
<p>This returns your plan and remaining allowance without using a transcript.</p>
<h2>3. Send a public video link</h2>
${snippet(command)}
<p>Read <code>text</code> from the JSON response. For plain text, append <code>?format=text</code> to the endpoint. Each successful request uses one transcript, including cache hits.</p>
<details><summary>Request fields and errors</summary>
<p>Send <code>url</code> or shared <code>text</code> containing a link. Add <code>lang</code> such as <code>hi</code> for Hindi when you know the language.</p>
<p>Add <code>include_segments: true</code> to include the existing transcript cues as <code>segments</code>, each with <code>start</code> and <code>end</code> in seconds and <code>text</code>. Omit it for the smaller text-only response. The web app uses these cues for search and subtitle downloads without a second request.</p>
<p>Check the HTTP status before copying a response. JSON errors include <code>code</code> and <code>message</code>.</p>
<p><b>401</b> Check your key. <b>422</b> Check whether the video is public and has speech. <b>429</b> Check the error code for rate or monthly limits. <b>503</b> Wait and try again later.</p></details>
<h2>4. A creator's recent videos</h2>
${snippet(['curl -sS "' + base + '/api/batches"', auth, '-H "Content-Type: application/json"', `-d '{"url":"https://www.youtube.com/@name","days":30,"max_videos":20}'`].join(" \\\n  "))}
<p>This starts a batch and returns <code>202</code> with its <code>id</code>. Works for YouTube channels and TikTok profiles. Instagram, X, Facebook and LinkedIn show profiles only to logged-in users: send their video links as <code>{"urls": [...]}</code> instead (up to 50).</p>
${snippet('curl -sS "' + base + '/api/batches/$BATCH_ID" ' + auth)}
<p>Read <code>status</code> (<code>listing</code>, <code>running</code>, <code>done</code> or <code>failed</code>) and each item's <code>text</code>, newest first. Texts come for 20 items at a time: use <code>?start=</code> with the <code>next_start</code> value for the next ones. Add <code>?format=text</code> for one text document. Each delivered transcript uses one from your monthly allowance. Batches are kept for 7 days. You can run one batch at a time and 10 a day.</p>`;
}
