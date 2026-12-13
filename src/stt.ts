import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { run } from "./run.js";
import type { Segment, TranscriptSource } from "./types.js";

export interface SttResult {
  language?: string;
  segments: Segment[];
}

interface Provider {
  name: TranscriptSource;
  transcribe(file: string, lang?: string): Promise<SttResult>;
}

function openAICompatible(
  name: TranscriptSource,
  baseUrl: string,
  key: string,
  model: string,
): Provider {
  return {
    name,
    async transcribe(file, lang) {
      const form = new FormData();
      form.append("file", new Blob([await readFile(file)], { type: "audio/mpeg" }), "audio.mp3");
      form.append("model", model);
      form.append("response_format", "verbose_json");
      if (lang) form.append("language", lang.split(/[-_]/)[0]);
      const res = await fetch(`${baseUrl.replace(/\/$/, "")}/audio/transcriptions`, {
        method: "POST",
        headers: key ? { Authorization: `Bearer ${key}` } : {},
        body: form,
      });
      if (!res.ok) {
        throw new Error(`${name} transcription failed: HTTP ${res.status} ${(await res.text()).slice(0, 400)}`);
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const j: any = await res.json();
      const segments: Segment[] = Array.isArray(j.segments)
        ? j.segments.map((s: Segment) => ({ start: s.start, end: s.end, text: String(s.text).trim() }))
        : [{ start: 0, end: j.duration ?? 0, text: String(j.text ?? "").trim() }];
      return { language: j.language, segments };
    },
  };
}

const here = dirname(fileURLToPath(import.meta.url));
const localScript = join(here, "..", "scripts", "local_whisper.py");

const local: Provider = {
  name: "whisper:local",
  async transcribe(file, lang) {
    const withs = ["--with", "faster-whisper", "--with", "av<16"];
    if (config.whisperCudaLibs) withs.push("--with", "nvidia-cublas-cu12", "--with", "nvidia-cudnn-cu12==9.*");
    const { stdout, stderr } = await run(
      config.uv,
      ["run", "--no-project", "--quiet", ...withs, "python", localScript, file, config.localModel, lang?.split(/[-_]/)[0] ?? ""],
      60 * 60_000,
    );
    const info = stderr.split("\n").find((l) => l.startsWith("faster-whisper:"));
    if (info) console.error(`… ${info}`);
    return JSON.parse(stdout);
  },
};

export function pickProvider(): Provider | null {
  const p = config.sttProvider;
  const groq = () => openAICompatible("whisper:groq", "https://api.groq.com/openai/v1", config.groqKey, config.groqModel);
  const openai = () => openAICompatible("whisper:openai", "https://api.openai.com/v1", config.openaiKey, config.openaiModel);
  const custom = () => openAICompatible("whisper:custom", config.customBaseUrl, config.customKey, config.customModel);
  switch (p) {
    case "none":
      return null;
    case "groq":
      return groq();
    case "openai":
      return openai();
    case "custom":
      return custom();
    case "local":
      return local;
    default:
      if (config.customBaseUrl) return custom();
      if (config.groqKey) return groq();
      if (config.openaiKey) return openai();
      return local;
  }
}

export async function transcribeParts(
  parts: { path: string; offset: number }[],
  lang?: string,
  onProgress?: (msg: string) => void,
): Promise<SttResult & { provider: TranscriptSource }> {
  const provider = pickProvider();
  if (!provider) throw new Error("This video has no captions and STT_PROVIDER=none.");
  const segments: Segment[] = [];
  let language: string | undefined;
  for (const [i, part] of parts.entries()) {
    onProgress?.(`Transcribing audio part ${i + 1}/${parts.length} with ${provider.name}`);
    const r = await provider.transcribe(part.path, lang);
    language ??= r.language;
    for (const s of r.segments) segments.push({ ...s, start: s.start + part.offset, end: s.end + part.offset });
  }
  return { language, segments, provider: provider.name };
}
