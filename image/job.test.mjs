// Run after npm run build. Use local fixtures. No network or model download.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const job = fileURLToPath(new URL("../dist/job.js", import.meta.url));
function run(t, scenario) {
  const dir = mkdtempSync(join(tmpdir(), "clerk-fixture-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, "yt-dlp"),
    `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const scenario = process.env.SCENARIO;
if (args.includes("-J")) {
  console.log(JSON.stringify({ id:"123", title:"Example", duration:scenario==="long"?61:2,
    subtitles:["audio","silent"].includes(scenario)?{}:{en:[]} }));
} else {
  const output=args[args.indexOf("-o")+1];
  if (["audio","silent"].includes(scenario)) {
    require("node:child_process").execFileSync("ffmpeg",["-loglevel","error","-f","lavfi","-i","sine=duration=2",output.replace("%(ext)s","wav")]);
  } else {
    const text=scenario==="large"?"a".repeat(251000):"Hello";
    fs.writeFileSync(output.replace("%(ext)s","en.vtt"),"WEBVTT\\n\\n00:00:00.000 --> 00:00:01.000\\n"+text+"\\n");
  }
}
`,
    { mode: 0o700 },
  );
  writeFileSync(
    join(dir, "python3"),
    `#!/bin/sh
set -eu
test "$1" = /opt/clerk/local_whisper.py
test -s "$2"
test "$3" = /opt/clerk/small
test "$4" = en
if [ "$SCENARIO" = silent ]; then echo '{"language":"en","segments":[]}'; exit 0; fi
echo '{"language":"en","segments":[{"start":0,"end":1,"text":"Audio"}]}'
`,
    { mode: 0o700 },
  );
  const result = spawnSync(
    "/usr/bin/timeout",
    [
      "--signal=KILL",
      "--",
      "600",
      process.execPath,
      job,
      "https://youtu.be/test",
      "--max-seconds",
      "60",
      "--lang",
      "en",
    ],
    {
      env: { PATH: dir + ":" + process.env.PATH, SCENARIO: scenario, TMPDIR: dir, HOME: dir },
      encoding: "utf8",
      timeout: 15000,
    },
  );
  assert.deepEqual(
    readdirSync(dir).filter((f) => f.startsWith("clerk-")),
    [],
  );
  return result;
}
for (const [scenario, source, text] of [
  ["captions", "captions", "Hello"],
  ["audio", "whisper", "Audio"],
]) {
  test(scenario + " returns one JSON object and cleans up", (t) => {
    const r = run(t, scenario);
    assert.equal(r.status, 0, r.stderr);
    const value = JSON.parse(r.stdout);
    assert.equal(value.source, source);
    assert.equal(value.segments[0].text, text);
    assert.equal(value.language, "en");
  });
}
// The Worker maps these exit codes to user messages (cloud/src/discomp.ts).
for (const [scenario, status, message] of [
  ["long", 67, "Video exceeds the duration limit."],
  ["large", 65, "Transcript exceeds the Discomp output limit."],
  ["silent", 66, "No speech detected."],
]) {
  test(scenario + " returns no partial output", (t) => {
    const r = run(t, scenario);
    assert.equal(r.stdout, "");
    assert.equal(r.status, status, r.stderr);
    assert.match(r.stderr, new RegExp(message.replace(".", "\\.")));
  });
}
