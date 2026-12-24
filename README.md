# Clerk

[![CI](https://github.com/HarshilShukla05/clerk/actions/workflows/ci.yml/badge.svg)](https://github.com/HarshilShukla05/clerk/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Your AI can't watch reels. Clerk lets it read them.

Paste a reel, Short or video link in Claude, Codex, Cursor or any other [MCP](https://modelcontextprotocol.io) client, and the transcript comes back in the chat. Clerk uses the video's own captions when it has them, and speech-to-text when it doesn't.

## Pick how to run it

| | Good for | Start |
|---|---|---|
| **Hosted** | Trying it now. Google sign-in, 25 free transcripts a month | Below |
| **Local** | Your own machine, no account, no limit | [docs/local-server.md](docs/local-server.md) |
| **Self-hosted service** | Running the whole service for other people, on Cloudflare | [cloud/README.md](cloud/README.md) |

### Hosted

```bash
claude mcp add --transport http clerk https://clerk.discomp.cloud/mcp   # Claude Code
codex mcp add clerk --url https://clerk.discomp.cloud/mcp               # Codex
```

In claude.ai: **Settings → Connectors → Add custom connector**, then paste `https://clerk.discomp.cloud/mcp`.
There is also a [REST API](https://clerk.discomp.cloud/developers/api).

Prefer a browser? Open the [web app](https://clerk.discomp.cloud/app). Search a completed
transcript for a quote, follow its source link, or download TXT, Markdown, SRT or VTT.
Subtitle downloads require existing timestamps. The last 20 results stay on that
browser: reopen, search or remove them without another transcription request.

### Local

You need Node 20+, `ffmpeg` and `yt-dlp`.

```bash
git clone https://github.com/HarshilShukla05/clerk.git && cd clerk
npm ci && npm run build
node dist/cli.js "https://www.youtube.com/watch?v=jNQXAC9IVRw" --timestamps   # try it
claude mcp add clerk -s user -- node "$PWD/dist/index.js"                     # add it to Claude Code
```

Videos without captions also need a speech-to-text provider (Groq, OpenAI or a local Whisper): see [the local guide](docs/local-server.md#speech-to-text-for-videos-with-no-captions).

## Tools

| Tool | Hosted | Local | What it does |
|---|---|---|---|
| `get_transcript` | yes | yes | One link in, transcript out |
| `search_transcript` | yes | | Where a word is said in a video, with times |
| `transcribe_profile` | yes | | A creator's recent videos, up to 90 days back and 50 videos |
| `transcribe_videos` | yes | | Up to 50 links in one request |
| `get_batch_transcripts` | yes | | Progress and results of the two above |
| `account_status` | yes | | Plan and transcripts left |
| `run_code` | | yes | The agent writes JavaScript against transcripts, so long ones stay out of the chat |

`transcribe_profile` reads YouTube channels and TikTok profiles. It does not read Instagram, X, Facebook or LinkedIn profiles: for those, send the video links with `transcribe_videos`. TikTok is currently off on the hosted service.

## How the hosted service works

```
MCP client ──OAuth──▶ Cloudflare Worker ──▶ in the cache? return it
                          │
                          ▼
                 Dispatcher (Durable Object) ──WebSocket──▶ fetch nodes (yt-dlp, ffmpeg)
                                                              │
                                 captions, or speech-to-text ◀┘  (node GPU or Workers AI)
```

Fetch nodes connect out to the Worker, so a node needs no open port. If one drops, its job moves to another.

## What is in this repo

| Path | |
|---|---|
| `src/` | Local MCP server, CLI and the fetch node (`fetchnode.ts`) |
| `cloud/` | The hosted service: Cloudflare Worker, database migrations, tests |
| `scripts/` | Whisper helpers and the fetch node installer |
| `image/` | Container image for transcript jobs on [Discomp](https://discomp.cloud) machines |
| `design/` | Launch page and design system |
| `docs/` | Guides and designs. The backlog, launch kit and release checklist are working notes for the hosted service |
| `ops/` | How the hosted service's own cloud node is set up |

## Use it responsibly

Clerk is for public videos you have a right to use. Transcripts belong to whoever made the video, and each platform's terms apply to you. Clerk doesn't get around logins, private accounts or paywalls, and changes that do will not be merged.

## Contributing

Bug reports and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately: see [SECURITY.md](SECURITY.md).

## License and credits

[MIT](LICENSE). Clerk stands on [yt-dlp](https://github.com/yt-dlp/yt-dlp), [FFmpeg](https://ffmpeg.org) and [faster-whisper](https://github.com/SYSTRAN/faster-whisper). Illustrations are from [Open Peeps](https://www.openpeeps.com) by Pablo Stanley (CC0).

This project is not affiliated with Clerk, Inc. (clerk.com), or with any of the video platforms it reads.
