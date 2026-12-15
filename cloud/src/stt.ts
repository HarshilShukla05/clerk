import type { Env } from "./env";
import type { Segment } from "./types";
import { ClerkError } from "./canonical";

const MODEL = "@cf/openai/whisper-large-v3-turbo";

/** Transcribe one audio part (base64 MP3). Retries once on a transient error. */
async function runWhisper(env: Env, b64: string, lang?: string): Promise<{ language?: string; segments: Segment[]; text: string }> {
  if (env.STT_FAKE) {
    return { language: "en", text: `fake transcript of ${b64.length} bytes`, segments: [{ start: 0, end: 1, text: `fake transcript of ${b64.length} bytes` }] };
  }
  const input: Record<string, unknown> = { audio: b64, vad_filter: true, condition_on_previous_text: false };
  if (lang) input.language = lang.split(/[-_]/)[0];
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const out = (await env.AI!.run(MODEL as any, input as any)) as any;
      const segments: Segment[] = (out.segments ?? [])
        .map((s: any) => ({ start: Number(s.start ?? 0), end: Number(s.end ?? 0), text: String(s.text ?? "").trim() }))
        .filter((s: Segment) => s.text);
      if (!segments.length && out.text) segments.push({ start: 0, end: out.transcription_info?.duration ?? 0, text: String(out.text).trim() });
      return { language: out.transcription_info?.language, segments, text: String(out.text ?? "") };
    } catch (err) {
      lastErr = err;
    }
  }
  throw new ClerkError("STT_FAILED", `Speech-to-text failed: ${(lastErr as Error)?.message ?? lastErr}`);
}

/** Transcribe all parts in parallel (bounded), then join with time offsets. */
export async function transcribeParts(
  env: Env,
  jobId: string,
  parts: { idx: number; offset: number }[],
  lang?: string,
): Promise<{ language?: string; segments: Segment[] }> {
  const results: { language?: string; segments: Segment[] }[] = new Array(parts.length);
  let next = 0;
  const worker = async () => {
    while (next < parts.length) {
      const i = next++;
      const part = parts[i];
      const obj = await env.STORE!.get(`tmp/${jobId}/${part.idx}`);
      if (!obj) throw new ClerkError("STT_FAILED", `Audio part ${part.idx} is missing.`);
      const r = await runWhisper(env, await obj.text(), lang);
      results[i] = { language: r.language, segments: r.segments.map((s) => ({ ...s, start: s.start + part.offset, end: s.end + part.offset })) };
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, parts.length) }, worker));
  return { language: results.find((r) => r?.language)?.language, segments: results.flatMap((r) => r.segments) };
}
