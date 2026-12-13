#!/usr/bin/env node
// Quick test without an agent:  node dist/cli.js <url> [--timestamps] [--lang=xx] [--mode=whisper] [--json] [--out=file.json] [--refresh] [--code='...']
import { writeFile } from "node:fs/promises";
import { runCode } from "./codemode.js";
import { formatTranscript } from "./format.js";
import { getTranscript } from "./transcript.js";

const args = process.argv.slice(2);
const flag = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.split("=").slice(1).join("=");
const code = flag("code");
const log = (m: string) => console.error(`… ${m}`);

if (code) {
  const r = await runCode(code, log);
  console.log(r.output);
  process.exit(r.ok ? 0 : 1);
}
const url = args.find((a) => !a.startsWith("--"));
if (!url) {
  console.error("Usage: clerk <url> [--timestamps] [--lang=en] [--mode=auto|captions|whisper]\n       clerk --code='return 1+1'");
  process.exit(2);
}
try {
  const t = await getTranscript(url, {
    lang: flag("lang"),
    mode: flag("mode") as "auto" | "captions" | "whisper" | undefined,
    refresh: args.includes("--refresh"),
    onProgress: log,
  });
  const out = flag("out");
  if (out) await writeFile(out, JSON.stringify(t));
  if (args.includes("--json")) console.log(JSON.stringify(t));
  else console.log(formatTranscript(t, { timestamps: args.includes("--timestamps") }));
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
