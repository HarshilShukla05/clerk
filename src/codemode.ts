import vm from "node:vm";
import { inspect } from "node:util";
import { config } from "./config.js";
import { chunks, fmtTime, search, slice, withTimestamps } from "./helpers.js";
import { getMetadata, getTranscript } from "./transcript.js";

/** The API the model sees. Keep this in step with buildApi(). */
export const API_TYPES = `
interface Segment { start: number; end: number; text: string }   // seconds
interface VideoMeta {
  url: string; id: string; platform: string; title: string; uploader?: string;
  uploadDate?: string; duration?: number; description?: string; language?: string;
  viewCount?: number; likeCount?: number; thumbnail?: string;
  captionLangs: string[]; autoCaptionLangs: string[];
}
interface Transcript extends VideoMeta {
  source: "captions" | "auto-captions" | "whisper:groq" | "whisper:openai" | "whisper:custom" | "whisper:local";
  transcriptLang?: string;
  text: string;            // full transcript, plain text
  segments: Segment[];     // timed pieces
  fetchedAt: string;
}
declare const video: {
  /** Fetch (and cache) a transcript. Captions first, then speech-to-text on the audio. */
  transcript(url: string, opts?: { lang?: string; mode?: "auto" | "captions" | "whisper"; refresh?: boolean }): Promise<Transcript>;
  /** Title, uploader, duration, description, caption languages. No transcription. */
  metadata(url: string): Promise<VideoMeta>;
  /** "[m:ss] text" lines, one per ~every seconds (default 15). */
  withTimestamps(t: Transcript, every?: number): string;
  /** Segments that match query, with ~contextSeconds of text around each hit. */
  search(t: Transcript, query: string | RegExp, contextSeconds?: number): { start: number; time: string; text: string }[];
  /** Text spoken between from and to (seconds). */
  slice(t: Transcript, from: number, to: number): string;
  /** Split text into chunks of at most maxChars (default 8000). */
  chunks(t: Transcript, maxChars?: number): string[];
  /** 75 -> "1:15" */
  fmtTime(seconds: number): string;
};
// Also available: console.log (output is returned to you), fetch, URL, JSON, Math, Date, Promise.
`.trim();

function buildApi(onProgress?: (m: string) => void) {
  return Object.freeze({
    transcript: (url: string, opts: { lang?: string; mode?: "auto" | "captions" | "whisper"; refresh?: boolean } = {}) =>
      getTranscript(url, { ...opts, onProgress }),
    metadata: (url: string) => getMetadata(url),
    withTimestamps,
    search,
    slice,
    chunks,
    fmtTime,
  });
}

export interface CodeResult {
  ok: boolean;
  output: string;
}

/**
 * Run model-written JavaScript with the `video` API in scope.
 * The code is the body of an async function: use `await` and `return` the value you want back.
 *
 * node:vm is not a hard security boundary. This is fine for a local server that
 * runs code from your own agent. Do not expose run_code to people you do not trust.
 */
export async function runCode(code: string, onProgress?: (m: string) => void): Promise<CodeResult> {
  const logs: string[] = [];
  const fmt = (args: unknown[]) =>
    args.map((a) => (typeof a === "string" ? a : inspect(a, { depth: 4, breakLength: 120 }))).join(" ");
  const sandbox = {
    video: buildApi(onProgress),
    console: {
      log: (...a: unknown[]) => logs.push(fmt(a)),
      info: (...a: unknown[]) => logs.push(fmt(a)),
      warn: (...a: unknown[]) => logs.push("[warn] " + fmt(a)),
      error: (...a: unknown[]) => logs.push("[error] " + fmt(a)),
    },
    fetch,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    setTimeout,
    clearTimeout,
  };
  const ctx = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });
  const wrapped = `(async () => {\n${code}\n})()`;

  let timer: NodeJS.Timeout | undefined;
  try {
    const script = new vm.Script(wrapped, { filename: "run_code.js" });
    const promise = script.runInContext(ctx, { timeout: 10_000 }) as Promise<unknown>;
    const timeout = new Promise<never>((_, rej) => {
      timer = setTimeout(() => rej(new Error(`run_code timed out after ${config.codeTimeoutMs} ms`)), config.codeTimeoutMs);
    });
    const value = await Promise.race([promise, timeout]);
    const parts: string[] = [];
    if (logs.length) parts.push(logs.join("\n"));
    if (value !== undefined) parts.push(typeof value === "string" ? value : JSON.stringify(value, null, 2));
    return { ok: true, output: parts.join("\n\n") || "(no output: return a value or console.log it)" };
  } catch (err) {
    const e = err as Error;
    return { ok: false, output: [logs.join("\n"), `Error: ${e.message}`].filter(Boolean).join("\n\n") };
  } finally {
    clearTimeout(timer);
  }
}
