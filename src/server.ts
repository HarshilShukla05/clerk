import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { API_TYPES, runCode } from "./codemode.js";
import { config } from "./config.js";
import { formatTranscript } from "./format.js";
import { getTranscript } from "./transcript.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function progressFn(extra: any): (msg: string) => void {
  const token = extra?._meta?.progressToken;
  let n = 0;
  return (msg: string) => {
    console.error(`[clerk] ${msg}`);
    if (token === undefined) return;
    extra
      .sendNotification({ method: "notifications/progress", params: { progressToken: token, progress: ++n, message: msg } })
      .catch(() => {});
  };
}

export function buildServer(): McpServer {
  const server = new McpServer(
    { name: "clerk", version: "0.1.0" },
    {
      instructions:
        "When the user shares or pastes a link to a reel, short, TikTok, YouTube/Vimeo video, X/Twitter video, " +
        "Facebook/LinkedIn video, podcast episode or any other online video or audio, call get_transcript with that link " +
        "before you answer, unless they clearly do not want its content. For long videos, or to search, compare or " +
        "slice transcripts without loading all the text, use run_code.",
    },
  );

  server.registerTool(
    "get_transcript",
    {
      title: "Get video transcript",
      description:
        "Get the transcript of a reel or video from its link (Instagram, YouTube, TikTok, X, Facebook, Vimeo, " +
        "Reddit, LinkedIn, podcasts and 1000+ other sites). Uses the platform's captions when they exist, otherwise " +
        "transcribes the audio. Call this whenever the user shares a video link. Results are cached.",
      inputSchema: {
        url: z.string().describe("Link to the reel / video / audio."),
        lang: z.string().optional().describe('Language code, e.g. "en", "hi". Default: the video\'s own language.'),
        timestamps: z.boolean().optional().describe("Add [m:ss] timestamps. Default false."),
        mode: z
          .enum(["auto", "captions", "whisper"])
          .optional()
          .describe("auto (default) = captions, else speech-to-text. whisper = always transcribe the audio."),
        max_chars: z
          .number()
          .int()
          .optional()
          .describe(`Cut the transcript at this many characters. Default ${config.maxChars}. 0 = no limit.`),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ url, lang, timestamps, mode, max_chars }, extra) => {
      try {
        const t = await getTranscript(url, { lang, mode, onProgress: progressFn(extra) });
        return {
          content: [
            { type: "text", text: formatTranscript(t, { timestamps, maxChars: max_chars ?? config.maxChars }) },
          ],
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: (err as Error).message }] };
      }
    },
  );

  server.registerTool(
    "run_code",
    {
      title: "Run code against the video API",
      description:
        "Code mode. Write the BODY of an async JavaScript function. It runs with a `video` object in scope. " +
        "Use await, and `return` only what you need, so long transcripts stay out of the chat. " +
        "Good for: long videos, searching for a topic, comparing several links, slicing by time, " +
        "reading only metadata, batching many links in parallel (Promise.all).\n\n" +
        "API:\n```ts\n" +
        API_TYPES +
        "\n```\n\nExample:\n```js\nconst t = await video.transcript(\"https://youtu.be/...\");\n" +
        "return { title: t.title, mins: Math.round(t.duration / 60), hits: video.search(t, \"pricing\").slice(0, 5) };\n```",
      inputSchema: {
        code: z.string().describe("Body of an async function. Must `return` a value or console.log output."),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ code }, extra) => {
      const r = await runCode(code, progressFn(extra));
      return { isError: !r.ok, content: [{ type: "text", text: r.output }] };
    },
  );

  server.registerPrompt(
    "transcript",
    {
      title: "Transcript of a video link",
      description: "Get the transcript of a reel or video, then work with it.",
      argsSchema: {
        url: z.string().describe("Video link"),
        task: z.string().optional().describe("What to do with it, e.g. summarize, extract steps, key quotes"),
      },
    },
    ({ url, task }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Get the transcript of ${url} with get_transcript. ` +
              (task ? `Then: ${task}` : "Then give me a short summary and the key points."),
          },
        },
      ],
    }),
  );

  return server;
}
