# Run Clerk on your own machine

This is the local MCP server: no account, no monthly limit, and your links stay on your computer (except audio you send to a speech-to-text provider you choose).

Works with Claude Code, Claude Desktop, claude.ai (remote connector), Codex, Cursor, and any other MCP client.
Sites: Instagram, YouTube, TikTok, X, Facebook, LinkedIn, Reddit, Vimeo, Apple Podcasts and the others in the `EXTRACTORS` list in [`src/ytdlp.ts`](../src/ytdlp.ts). To allow more [yt-dlp](https://github.com/yt-dlp/yt-dlp) sites, set `YTDLP_EXTRACTORS`.

## How it works

```
link ──▶ yt-dlp reads the video info
           ├─ captions exist?  ──▶ download captions ──▶ clean text      (fast, free)
           └─ no captions      ──▶ download audio ──▶ speech-to-text     (Groq / OpenAI / local Whisper)
                                                          │
                                       cache (~/.cache/clerk) ◀┘
```

## Tools (code mode)

The server exposes two tools and one prompt:

| Name | What it does |
|---|---|
| `get_transcript` | `url` in, transcript out. Title, author, post caption, transcript. Options: `lang`, `timestamps`, `mode`, `max_chars`. |
| `run_code` | **Code mode.** The agent writes JavaScript against a typed `video` API. The code runs in the server and returns only what the agent asks for. Long transcripts do not fill the chat. |
| prompt `transcript` | In Claude Code: `/mcp__clerk__transcript <url> [task]` |

`video` API inside `run_code`:

```ts
video.transcript(url, { lang?, mode?: "auto"|"captions"|"whisper", refresh? }) // -> Transcript {title, text, segments[], ...}
video.metadata(url)                  // title, author, duration, description, caption languages
video.search(t, "pricing", 10)       // hits with 10 s of context
video.slice(t, 60, 120)              // text from 1:00 to 2:00
video.withTimestamps(t, 15)          // "[m:ss] text" lines
video.chunks(t, 8000)                // split for map-reduce
video.fmtTime(75)                    // "1:15"
```

Example the agent can write:

```js
const urls = ["https://www.instagram.com/reel/AAA/", "https://youtu.be/BBB"];
const ts = await Promise.all(urls.map((u) => video.transcript(u)));
return ts.map((t) => ({ title: t.title, hits: video.search(t, "cold email").map((h) => h.time) }));
```

## Install

Requirements: Node 20+, `ffmpeg`, `yt-dlp`.

```bash
# macOS
brew install ffmpeg yt-dlp
# or anywhere with uv
uv tool install yt-dlp

git clone https://github.com/HarshilShukla05/clerk.git
cd clerk
npm ci
npm run build

# test without an agent
node dist/cli.js "https://www.youtube.com/watch?v=jNQXAC9IVRw" --timestamps
```

Keep yt-dlp current (`yt-dlp -U`, `brew upgrade yt-dlp` or `uv tool upgrade yt-dlp`). Sites change often, and an old yt-dlp is the most common cause of failures.

## Speech-to-text (for videos with no captions)

Most reels have no captions, so the server needs a speech-to-text provider. With the GPU runner backend (below) you need no API key. Otherwise the server picks the first provider that is configured:

| Provider | Env | Notes |
|---|---|---|
| custom | `STT_BASE_URL`, `STT_API_KEY`, `STT_MODEL` | Any OpenAI-compatible `/audio/transcriptions` endpoint |
| Groq | `GROQ_API_KEY` | `whisper-large-v3-turbo`. Fast and low cost. Recommended. |
| OpenAI | `OPENAI_API_KEY` | `whisper-1` (change with `OPENAI_STT_MODEL`) |
| local | needs `uv` | faster-whisper on your machine. Free, offline. Model: `LOCAL_WHISPER_MODEL` (default `small`). The first run downloads the model. GPU: `WHISPER_DEVICE=cuda`, and `WHISPER_CUDA_LIBS=1` if CUDA libs are not installed system-wide. |

Force one with `STT_PROVIDER=groq|openai|custom|local|none`.

## Logins (Instagram and others)

Instagram, and sometimes TikTok, X, Facebook and YouTube, block anonymous requests. Give yt-dlp your browser's login cookies:

```
YTDLP_COOKIES_FROM_BROWSER=chrome      # or firefox, safari, edge, brave
# or
YTDLP_COOKIES=/path/to/cookies.txt     # Netscape format
```

Use an account you are OK to use for this. Heavy use can get an account rate-limited or banned, and the platform's terms apply to you.
A cookies file is a live login. Never share or commit it.

## Connect it to your agent

Replace `/ABS/PATH` with the real path to this folder.

**Claude Code**

```bash
claude mcp add clerk -s user \
  -e GROQ_API_KEY=gsk_... -e YTDLP_COOKIES_FROM_BROWSER=chrome \
  -- node /ABS/PATH/clerk/dist/index.js
```

**Codex** (`~/.codex/config.toml`)

```toml
[mcp_servers.clerk]
command = "node"
args = ["/ABS/PATH/clerk/dist/index.js"]
env = { GROQ_API_KEY = "gsk_...", YTDLP_COOKIES_FROM_BROWSER = "chrome" }
tool_timeout_sec = 600
```

**Claude Desktop / Cursor** (`claude_desktop_config.json` / `.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "clerk": {
      "command": "node",
      "args": ["/ABS/PATH/clerk/dist/index.js"],
      "env": { "GROQ_API_KEY": "gsk_...", "YTDLP_COOKIES_FROM_BROWSER": "chrome" }
    }
  }
}
```

## Run the heavy work on your GitHub self-hosted GPU runner

Set `TRANSCRIBE_BACKEND=github` and the MCP server does no download or transcription work itself. For each new link it:

1. starts the `transcribe` workflow (`.github/workflows/transcribe.yml`) on your self-hosted runner,
2. waits for the run (progress goes to the agent),
3. downloads `transcript.json` from the run's artifact, saves it in the local cache, and deletes the artifact.

On the runner, Whisper `large-v3-turbo` runs on the GPU. Downloads also come from the runner's IP. A home IP gets fewer "are you a bot" blocks than a cloud IP.

> **Use a private repo for this.** Do not register a self-hosted runner on a public repo: a pull request from a stranger can carry a workflow that runs code on your machine. A fork of a public repo is also public, so push a copy of Clerk to a new private repo instead. See [GitHub's guidance](https://docs.github.com/en/actions/reference/security/secure-use#hardening-for-self-hosted-runners).

### One-time setup

1. **Runner on your private copy.** A runner on a personal account belongs to one repo: **Settings → Actions → Runners → New self-hosted runner**.
2. **Runner machine needs:** NVIDIA driver, `ffmpeg`, `bash`, `curl`. The workflow installs `uv`, `yt-dlp`, faster-whisper and the CUDA libraries (cuBLAS and cuDNN as pip wheels) by itself. The first run downloads about 3 GB (CUDA libraries + model). Later runs use the runner's cache.
3. **Repo variables** (Settings → Secrets and variables → Actions → Variables), all optional:

   | Variable | Default | |
   |---|---|---|
   | `RUNNER_LABELS` | `["self-hosted","Linux","X64"]` | JSON list, e.g. `["self-hosted","Linux","X64","gpu"]` |
   | `WHISPER_MODEL` | `large-v3-turbo` | `large-v3` is more accurate and slower |
   | `WHISPER_DEVICE` | `auto` | `cuda` to fail fast when the GPU is not used |
   | `WHISPER_CUDA_LIBS` | `1` | `0` if the machine has CUDA 12 + cuDNN 9 installed system-wide |
   | `YTDLP_COOKIES_FROM_BROWSER` | | e.g. `chrome`, if a logged-in browser is on the runner machine |

   Secret `YTDLP_COOKIES_TXT`: the text of a Netscape `cookies.txt` (for Instagram).
4. **Test it by hand:** Actions → **transcribe** → Run workflow → paste a link. The transcript shows in the run summary. The "Check tools" step prints the GPU name.
5. **Token for the MCP server:** create a fine-grained personal access token. Repository access: only your private copy. Permissions: **Actions: Read and write**. Nothing else.
6. **MCP config**, e.g. Claude Code:

   ```bash
   claude mcp add clerk -s user \
     -e TRANSCRIBE_BACKEND=github \
     -e GITHUB_RUNNER_REPO=<you>/<your-private-copy> \
     -e GITHUB_RUNNER_TOKEN=github_pat_... \
     -- node /ABS/PATH/clerk/dist/index.js
   ```

   | Env | Default | |
   |---|---|---|
   | `GITHUB_RUNNER_WORKFLOW` | `transcribe.yml` | |
   | `GITHUB_RUNNER_REF` | `main` | Branch the workflow runs from |
   | `GITHUB_RUNNER_TIMEOUT_MS` | `1800000` | |
   | `GITHUB_API_URL` | `https://api.github.com` | For GitHub Enterprise |

Each run has a fixed start cost: job pickup, checkout and `npm ci`. Expect that cost on top of the transcription time. Repeat links come from the local cache and start no job.

The workflow scripts use `bash`. On a Windows runner, install Git for Windows, and install `uv` by hand.

### Faster option: run the server on the GPU machine

To skip the per-job start cost, run the MCP server on the GPU machine itself in HTTP mode (see "Share from your phone") with `STT_PROVIDER=local LOCAL_WHISPER_MODEL=large-v3-turbo WHISPER_CUDA_LIBS=1`. Then connect your agents to that URL.

## Share from your phone (remote mode)

Run the server in HTTP mode on a machine that stays on, and make it public with a tunnel:

```bash
MCP_AUTH_TOKEN=$(openssl rand -hex 16) GROQ_API_KEY=gsk_... YTDLP_COOKIES=/path/cookies.txt \
  PORT=8787 node dist/index.js --http
cloudflared tunnel --url http://localhost:8787      # or ngrok http 8787
```

In claude.ai: Settings → Connectors → Add custom connector → `https://<tunnel-host>/mcp?key=<MCP_AUTH_TOKEN>`.
Then on your phone: open a reel → Share → Copy link (or share it to the Claude app) → send it in the chat.

The endpoint also accepts `Authorization: Bearer <token>`. `GET /health` returns `ok`.

## Other settings

| Env | Default | |
|---|---|---|
| `TRANSCRIPT_MAX_CHARS` | `60000` | Cap on text that `get_transcript` returns. Use `run_code` for more. |
| `TRANSCRIPT_CACHE_DIR` | `~/.cache/clerk` | Delete it to clear the cache. |
| `CODE_TIMEOUT_MS` | `600000` | Time limit for one `run_code` call. |
| `YTDLP_PATH`, `FFMPEG_PATH`, `UV_PATH` | from `PATH` | |

## Security note

`run_code` runs agent-written JavaScript in a `node:vm` context. That is not a hard sandbox. It is fine for your own agent on your own machine. In HTTP mode, always set `MCP_AUTH_TOKEN`, and do not give the URL to people you do not trust.

## Limits

- Audio over about 100 minutes goes to the speech-to-text API in 20-minute parts.
- Datacenter IPs (cloud servers) often get "Sign in to confirm you're not a bot" from YouTube. Run the server at home, or give it cookies.
- Private posts need cookies from an account that can see them.
