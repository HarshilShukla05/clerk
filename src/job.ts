#!/usr/bin/env node
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { run } from "./run.js";
import { parseSubtitles } from "./vtt.js";
import { downloadAudio, downloadSubtitle, fetchInfo, pickSubtitle, toMeta } from "./ytdlp.js";

/** Exit codes the Worker maps to user messages. Keep in sync with cloud/src/discomp.ts. */
const EXIT = { failed: 1, outputTooLarge: 65, noSpeech: 66, tooLong: 67 } as const;

class JobError extends Error {
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message);
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    options: { lang: { type: "string" }, "max-seconds": { type: "string", default: "600" } },
    allowPositionals: true,
  });
  const limit = Number(values["max-seconds"]);
  if (positionals.length !== 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 10800) {
    throw new Error("Expected one video link and a duration limit from 1 to 10800 seconds.");
  }
  const url = new URL(positionals[0]);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) {
    throw new Error("Expected a public video link.");
  }
  if (values.lang && !/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(values.lang)) throw new Error("Invalid language.");
  const raw = await fetchInfo(url.href);
  const info = raw._type === "playlist" ? raw.entries?.[0] : raw;
  if (!info || info.is_live) throw new Error("Expected a recorded video.");
  const full = toMeta(info, url.href);
  const { id, platform, title, uploader, uploadDate, duration } = full;
  if (duration && duration > limit) throw new JobError("Video exceeds the duration limit.", EXIT.tooLong);
  const meta = { id, platform, title, uploader, uploadDate, duration, url: url.href };
  const dir = await mkdtemp(join(tmpdir(), "clerk-"));
  try {
    const choice = pickSubtitle(full, values.lang);
    if (choice) {
      const segments = await downloadSubtitle(info, choice, dir)
        .then(parseSubtitles)
        .catch(() => {
          console.error("Caption retrieval failed. Trying audio.");
          return [];
        });
      if (segments.length) {
        if (segments.some((s) => s.end > limit + 0.5)) throw new JobError("Captions exceed the duration limit.", EXIT.tooLong);
        return {
          meta,
          language: choice.lang.replace(/-orig$/, ""),
          source: choice.auto ? "auto-captions" : "captions",
          segments,
        };
      }
    }
    await downloadAudio(info, dir, limit, limit);
    const audio = join(dir, "audio.mp3");
    const probe = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", audio]);
    const seconds = Number(probe.stdout);
    if (!(seconds > 0 && seconds <= limit + 0.5))
      throw seconds > limit + 0.5
        ? new JobError("Audio exceeds the duration limit.", EXIT.tooLong)
        : new Error("Audio duration is unavailable.");
    const speech = await run("python3", [
      "/opt/clerk/local_whisper.py",
      audio,
      "/opt/clerk/small",
      values.lang?.split("-")[0] || "",
    ]);
    const { language, segments } = JSON.parse(speech.stdout);
    if (!segments.length) throw new JobError("No speech detected.", EXIT.noSpeech);
    return { meta: { ...meta, duration: duration ?? seconds }, language, source: "whisper", segments };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

main()
  .then((result) => {
    const line = JSON.stringify(result) + "\n";
    // Discomp keeps the last 256 KiB of stdout; stay below it so the JSON is never cut.
    if (Buffer.byteLength(line) > 250_000) {
      console.error("Transcript exceeds the Discomp output limit.");
      process.exitCode = EXIT.outputTooLarge;
      return;
    }
    process.stdout.write(line);
  })
  .catch((error) => {
    // yt-dlp errors can contain signed URLs. Keep those out of the job result:
    // only our own messages pass through.
    if (error instanceof JobError) {
      console.error(error.message);
      process.exitCode = error.code;
      return;
    }
    console.error("Cannot transcribe this video.");
    process.exitCode = EXIT.failed;
  });
