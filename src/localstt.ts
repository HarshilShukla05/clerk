/**
 * Speech-to-text on the fetch node's own GPU, through scripts/whisper_worker.py (model loaded once).
 * The node uses it only while the queue is short. Otherwise it uploads the audio and the service
 * transcribes it with Workers AI, so a busy GPU never makes users wait.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

export interface LocalSegment {
  start: number;
  end: number;
  text: string;
}

interface Waiting {
  resolve: (r: { language?: string; segments: LocalSegment[] }) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_CMD =
  'uv run --no-project --with faster-whisper --with "av<16" --with nvidia-cublas-cu12 --with "nvidia-cudnn-cu12==9.*" python scripts/whisper_worker.py';

export class LocalStt {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private waiting = new Map<string, Waiting>();
  private ready = false;
  private restartMs = 2000;
  private seq = 0;
  /** Seconds of compute per second of audio, learned from finished jobs (starts at the load-test value). */
  private secondsPerAudioSecond = 0.12;
  info = "";

  constructor(
    private readonly cmd = process.env.LOCAL_STT_CMD || DEFAULT_CMD,
    /** Jobs allowed to wait behind the running one. */
    private readonly maxWaiting = Number(process.env.LOCAL_STT_MAX_WAITING ?? 1),
    private readonly log: (...a: unknown[]) => void = console.error,
  ) {}

  start() {
    this.ready = false;
    const p = spawn("bash", ["-c", this.cmd], { cwd: REPO, env: process.env, stdio: ["pipe", "pipe", "pipe"] });
    this.proc = p;
    createInterface({ input: p.stdout }).on("line", (line) => this.onLine(line));
    createInterface({ input: p.stderr }).on("line", (line) => {
      if (/error|warn|fail/i.test(line)) this.log(`whisper: ${line.slice(0, 300)}`);
    });
    p.on("exit", (code) => {
      if (this.proc !== p) return;
      this.proc = null;
      this.ready = false;
      for (const [id, w] of this.waiting) {
        clearTimeout(w.timer);
        w.reject(new Error(`whisper worker exited (${code})`));
        this.waiting.delete(id);
      }
      this.log(`whisper worker exited (${code}); restart in ${this.restartMs} ms`);
      setTimeout(() => this.start(), this.restartMs);
      this.restartMs = Math.min(this.restartMs * 2, 300_000);
    });
  }

  private onLine(line: string) {
    let msg: any;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.ready) {
      this.ready = true;
      this.restartMs = 2000;
      this.info = `${msg.model} on ${msg.device} (${msg.compute})`;
      this.log(`whisper worker ready: ${this.info}`);
      return;
    }
    const w = this.waiting.get(msg.id);
    if (!w) return;
    clearTimeout(w.timer);
    this.waiting.delete(msg.id);
    if (msg.error) w.reject(new Error(msg.error));
    else w.resolve({ language: msg.language, segments: msg.segments ?? [] });
  }

  /** True when the worker is up, whatever the queue. */
  isReady(): boolean {
    return this.ready && !!this.proc;
  }

  /** True when the worker is up and the queue has room. */
  accepts(): boolean {
    return this.ready && !!this.proc && this.waiting.size <= this.maxWaiting;
  }

  /** Expected wait (s) for a new job of `audioSeconds`: the jobs ahead plus this one. */
  estimate(audioSeconds: number, queuedAudioSeconds: number): number {
    return (queuedAudioSeconds + audioSeconds) * this.secondsPerAudioSecond;
  }

  get queued(): number {
    return this.waiting.size;
  }

  transcribe(path: string, audioSeconds: number, lang?: string): Promise<{ language?: string; segments: LocalSegment[] }> {
    const proc = this.proc;
    if (!proc || !this.ready) return Promise.reject(new Error("whisper worker not ready"));
    const id = `j${++this.seq}`;
    const t0 = Date.now();
    const ahead = this.waiting.size;
    // Generous limit: 4x the expected time for everything in the queue, at least 60 s.
    const limitMs = Math.max(60_000, 4000 * this.estimate(audioSeconds, 600 * this.waiting.size));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error("whisper worker timed out"));
        // A stuck GPU job blocks the queue: restart the worker.
        proc.kill("SIGKILL");
      }, limitMs);
      this.waiting.set(id, {
        timer,
        reject,
        resolve: (r) => {
          if (audioSeconds > 20 && ahead === 0) {
            const rate = (Date.now() - t0) / 1000 / audioSeconds;
            this.secondsPerAudioSecond = this.secondsPerAudioSecond * 0.7 + rate * 0.3;
          }
          resolve(r);
        },
      });
      proc.stdin.write(JSON.stringify({ id, path, lang: lang || null }) + "\n");
    });
  }

  stop() {
    const p = this.proc;
    this.proc = null;
    p?.kill();
  }
}
