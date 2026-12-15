# Clerk launch kit

Every claim here was checked against the live service on 2026-12-15. TikTok is not available yet (blocked where the node runs), so it is left out. Facebook often asks for a login, so it is not advertised.

Everything here is ready to copy. Replace `[demo.mp4]` with a 20-second screen recording (script at the end).
Connector URL: `https://clerk.discomp.cloud/mcp`

## The one-liners

- Your AI can't watch reels. Now it can read them.
- Paste a reel into Claude. Get the transcript. That's it.
- Stop pausing reels to take notes.
- The missing "watch this for me" button for your AI.
- 47 saved reels. 0 watched. Clerk fixes the second number.

## X (Twitter)

**Launch post**

> Claude can read PDFs, code, spreadsheets…
> but paste a reel and it goes 👀
>
> So I built Clerk. Paste any Instagram reel, YouTube Short or X video link into Claude, and the transcript drops into the chat in about 15 seconds.
>
> Free: clerk.discomp.cloud
> [demo.mp4]

**Thread (reply to the launch post)**

> 1/ How it works: add one connector URL in Claude → sign in with Google → paste links forever.
>
> 2/ Things people do with it:
> • "Summarize this 12-minute podcast clip in 5 bullets"
> • "Turn this reel into a LinkedIn post"
> • "What supplement does he recommend and is it backed by research?"
> • "Pull every recipe step from this cooking reel"
>
> 3/ Works with Instagram, YouTube, X, LinkedIn, Apple Podcasts and 14 more sites. Popular reels come back instantly because transcripts are cached.
>
> 4/ 25 free transcripts a month, no card. Built on Cloudflare + a GPU running Whisper.
> clerk.discomp.cloud

**Short posts for later days**

> My "saved reels" folder was a graveyard. Now I paste them into Claude and ask "anything here worth my time?" It says no 80% of the time. Freedom.

> Hot take: half of all reels are a 2-line tweet with a 60-second intro. Clerk gives you the 2 lines.

> Claude after installing Clerk: "I watched the reel. The tip is 'drink water'. You're welcome."

## LinkedIn

> I save 10+ reels and videos a week "to watch later". I watch maybe one.
>
> So I built Clerk: a connector that lets Claude read any Instagram reel, YouTube Short or video. Paste the link, and the transcript lands in the chat in about 10 seconds. Then you can ask Claude to summarize it, fact-check it, or turn it into notes or a post.
>
> What I use it for:
> → Research: pull the key claims out of a 20-minute interview
> → Content: turn a creator's reel into talking points (with credit)
> → Learning: cooking steps, workout routines, tool tutorials, as text
>
> It works with Instagram, YouTube, X, LinkedIn, Apple Podcasts and 14 more sites. Free: 25 transcripts a month, videos up to 10 minutes.
>
> Try it: clerk.discomp.cloud
> Feedback welcome, especially the weird links that break it.

## Reddit

**r/ClaudeAI** (title + body; Reddit dislikes hype, so keep it plain)

> **I made a connector that lets Claude read Instagram reels / YouTube videos / X videos**
>
> Claude can't open video links, which annoyed me every time someone sent me a reel. So I built Clerk, a remote MCP connector. You add `https://clerk.discomp.cloud/mcp` as a custom connector, sign in with Google, and then any video link you paste gets its transcript pulled into the chat.
>
> - Captions are used when the video has them; otherwise it runs Whisper on a GPU.
> - About 15 s for a new reel, instant for one someone already asked for.
> - Public posts only. 25 free a month.
>
> Happy to answer questions about how it's built (Cloudflare Workers + Durable Objects + a home GPU node). Links that fail are very useful bug reports.

**Also fits:** r/mcp, r/SideProject, r/productivity, r/ContentCreators (lead with the use case, not the tech).

## Product Hunt

- **Name:** Clerk
- **Tagline (60 chars):** Paste any reel or video link. Your AI reads the transcript.
- **Description:** Clerk is a connector for Claude that turns Instagram reels, YouTube videos, X videos and podcast clips into text inside your chat. Summarize, quote, fact-check or repurpose any video without watching it. Free to start.
- **First comment:** why you built it (the "watch later" graveyard), how it works in 3 steps, and what is next (more AI apps, longer videos on Pro).

## Jokes and meme lines

- "Me: *sends Claude a reel* / Claude: I'm a large language model, I can't see— / Clerk: 🫡 transcript attached"
- POV: your AI finally watched the reel your friend sent you 3 weeks ago.
- Clerk: because "did you see the reel I sent?" deserves an answer.
- Reels: 60 seconds. Useful content: 6 seconds. Clerk: finds the 6.
- My screen time dropped 40% and my knowledge went up. Coincidence? (Yes. But also no.)
- Claude reading reels is the closest thing to a personal intern that doesn't need coffee.

## Example prompts for the demo and the posts

1. "Summarize this reel in 3 bullets: <link>"
2. "Turn this cooking reel into a shopping list and steps: <link>"
3. "Is what this guy says about creatine true? Check it: <link>"
4. "Write a LinkedIn post inspired by this, credit the creator: <link>"
5. "Find where they talk about pricing in this podcast: <link>" (uses search)
6. "Translate this Hindi reel to English: <link>"

## 20-second demo video script

1. (0–3 s) Phone or Claude desktop, a reel playing. Caption: "Claude can't watch this."
2. (3–8 s) Copy link → paste in Claude: "What are the 3 tips in this reel?"
3. (8–15 s) Clerk tool call → answer appears with the 3 tips.
4. (15–20 s) Caption: "Now it can. clerk.discomp.cloud · free"

Record at 1080×1920 for reels/shorts/TikTok and 1920×1080 for X/LinkedIn.

## Launch-day order

1. Post the demo on your own Instagram as a reel (the product explaining itself on the platform it reads).
2. X launch post + thread, pin it.
3. r/ClaudeAI and r/mcp posts (different text, not cross-posts).
4. LinkedIn post at your audience's morning.
5. Product Hunt the following Tuesday–Thursday, 12:01 AM PT.
6. Watch `/admin` for sign-ups, connections and failing links, and reply to every comment in the first 2 hours.
