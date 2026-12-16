import type { Env } from "./env";

/**
 * POST /node/stt — speech-to-text for fetch nodes without a GPU (the GCP VM).
 * Body: one audio part (16 kHz mono MP3, ≤ 5 min) as base64 text. Query: ?lang=xx (optional).
 * Uses the Worker's AI binding (Workers AI whisper-large-v3-turbo): free up to the daily allowance,
 * no extra key on the node. When Workers AI refuses (allowance used up, overload), the node falls
 * back to its own CPU Whisper.
 */
const MAX_B64 = 12 * 1024 * 1024;
const MODEL = "@cf/openai/whisper-large-v3-turbo";

interface WhisperOut {
  text?: string;
  transcription_info?: { language?: string };
  segments?: { start: number; end: number; text: string; no_speech_prob?: number; avg_logprob?: number; compression_ratio?: number }[];
}

type Seg = { start: number; end: number; text: string };

/** Phrases Whisper invents on music or silence (seen live: "Thank you. Thank you. Thank you." on a song). */
const FILLER = new Set([
  "thank you", "thank you so much", "thanks for watching", "thank you for watching", "thanks for watching!",
  "please subscribe", "subscribe", "like and subscribe", "you", "bye", "bye bye", "music", "applause", "laughter",
  "subtitles by the amara.org community", "ご視聴ありがとうございました", "谢谢观看", "धन्यवाद",
]);
const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();

/**
 * Keep real speech. strict (the no-filter retry on music) also drops low-confidence pieces, filler
 * phrases, and a result that is one short phrase repeated: on music those are inventions, and a wrong
 * transcript is worse than "no words found".
 */
export function cleanSegments(
  raw: { start: number; end: number; text: string; no_speech_prob?: number; avg_logprob?: number; compression_ratio?: number }[],
  strict: boolean,
): Seg[] {
  let segs = raw
    .filter((s) => typeof s?.text === "string" && Number.isFinite(s.start) && Number.isFinite(s.end))
    .filter((s) => s.text.trim() && !/^[♪♫♬\s.\-]+$/.test(s.text))
    .filter((s) => !strict || ((s.no_speech_prob ?? 0) <= 0.5 && (s.avg_logprob ?? 0) >= -1 && (s.compression_ratio ?? 0) <= 2.4))
    .map((s) => ({ start: Math.round(s.start * 100) / 100, end: Math.round(s.end * 100) / 100, text: s.text.trim() }));
  if (strict) {
    segs = segs.filter((s) => !FILLER.has(norm(s.text)) && !norm(s.text).split(" ").every((w) => FILLER.has(w) || w === "thank" || w === "you"));
    const words = segs.flatMap((s) => norm(s.text).split(" ")).filter(Boolean);
    const distinct = new Set(words);
    // One short phrase over and over ("I'm a child, I'm a child, ...") is a loop, not lyrics we can trust.
    if ((words.length >= 6 && distinct.size / words.length <= 0.3) || (words.length >= 4 && distinct.size <= 2)) segs = [];
  }
  return segs;
}

function clean(out: WhisperOut, strict: boolean): Seg[] {
  return cleanSegments(out.segments ?? [], strict);
}

export async function nodeStt(req: Request, env: Env, url: URL): Promise<Response> {
  if (!env.AI) return Response.json({ ok: false, error: "no AI binding" }, { status: 503 });
  const len = Number(req.headers.get("Content-Length") || 0);
  if (len > MAX_B64) return Response.json({ ok: false, error: "too large" }, { status: 413 });
  const audio = await req.text();
  if (!audio || audio.length > MAX_B64 || !/^[A-Za-z0-9+/=\s]+$/.test(audio.slice(0, 200))) {
    return Response.json({ ok: false, error: "expected base64 audio" }, { status: 400 });
  }
  const lang = url.searchParams.get("lang");
  const input: Record<string, unknown> = { audio, vad_filter: true };
  if (lang && /^[a-z]{2,3}$/i.test(lang)) input.language = lang.toLowerCase();
  const t0 = Date.now();
  try {
    const ai = env.AI as unknown as { run: (m: string, i: unknown) => Promise<WhisperOut> };
    let out = (await ai.run(MODEL, input)) ?? {};
    let segments = clean(out, false);
    let retried = false;
    // Singing over music often fails the voice filter; retry once without it, keeping only the
    // pieces Whisper rates as speech (same rule as the node's own Whisper).
    if (!segments.length) {
      retried = true;
      out = (await ai.run(MODEL, { ...input, vad_filter: false })) ?? {};
      segments = clean(out, true);
    }
    return Response.json({ ok: true, language: out.transcription_info?.language ?? null, segments, retried_without_vad: retried, ms: Date.now() - t0, engine: "workers-ai/whisper-large-v3-turbo" });
  } catch (err) {
    const msg = String((err as Error)?.message ?? err).slice(0, 300);
    console.warn("node stt failed", msg);
    // 503 tells the node to use its own fallback; nothing here is the user's fault.
    return Response.json({ ok: false, error: msg }, { status: 503 });
  }
}
