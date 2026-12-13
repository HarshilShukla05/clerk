import { execFile } from "node:child_process";

export interface RunResult {
  stdout: string;
  stderr: string;
}

export function run(cmd: string, args: string[], timeoutMs = 15 * 60_000): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      { maxBuffer: 256 * 1024 * 1024, timeout: timeoutMs, env: process.env },
      (err, stdout, stderr) => {
        if (err) {
          const e = err as NodeJS.ErrnoException;
          if (e.code === "ENOENT") {
            reject(new Error(`'${cmd}' is not installed or not on PATH.`));
            return;
          }
          const tail = String(stderr || "").trim().split("\n").slice(-6).join("\n");
          reject(new Error(`${cmd} failed: ${tail || err.message}`));
          return;
        }
        resolve({ stdout: String(stdout), stderr: String(stderr) });
      },
    );
  });
}
