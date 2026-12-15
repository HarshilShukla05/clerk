import { homedir } from "node:os";
import { join } from "node:path";

const env = process.env;

export const config = {
  ytdlp: env.YTDLP_PATH || "yt-dlp",
  ffmpeg: env.FFMPEG_PATH || "ffmpeg",
  /** Netscape cookies.txt file. Needed for most Instagram / some TikTok / X links. */
  cookiesFile: env.YTDLP_COOKIES || "",
  /** e.g. "chrome", "firefox", "safari". Reads cookies straight from your browser. */
  cookiesFromBrowser: env.YTDLP_COOKIES_FROM_BROWSER || "",
  /** e.g. http://user:pass@proxy:port — all yt-dlp traffic goes through it. */
  proxy: env.YTDLP_PROXY || "",
  /** Proxy only for these sites (comma-separated), e.g. "tiktok.com" when the node's network blocks it. */
  proxySites: (env.PROXY_SITES || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
  /** The proxy for PROXY_SITES, e.g. socks5h://127.0.0.1:40000 (Cloudflare WARP through wireproxy). */
  sitesProxy: env.PROXY_URL || "",
  /** auto | groq | openai | custom | local | none */
  sttProvider: (env.STT_PROVIDER || "auto").toLowerCase(),
  groqKey: env.GROQ_API_KEY || "",
  groqModel: env.GROQ_STT_MODEL || "whisper-large-v3-turbo",
  openaiKey: env.OPENAI_API_KEY || "",
  openaiModel: env.OPENAI_STT_MODEL || "whisper-1",
  /** Any OpenAI-compatible /audio/transcriptions endpoint (custom provider). */
  customBaseUrl: env.STT_BASE_URL || "",
  customKey: env.STT_API_KEY || "",
  customModel: env.STT_MODEL || "whisper-1",
  /** faster-whisper model for the local provider: tiny | base | small | medium | large-v3 ... */
  localModel: env.LOCAL_WHISPER_MODEL || "small",
  /** auto | cuda | cpu */
  whisperDevice: env.WHISPER_DEVICE || "auto",
  /** Add NVIDIA cuBLAS + cuDNN pip wheels to the local Whisper env (for GPU machines without system CUDA libs). */
  whisperCudaLibs: env.WHISPER_CUDA_LIBS === "1",
  /** local = do the work on this machine. github = run it on a GitHub Actions (self-hosted GPU) runner. */
  backend: (env.TRANSCRIBE_BACKEND || "local").toLowerCase(),
  githubRepo: env.GITHUB_RUNNER_REPO || "",
  githubToken: env.GITHUB_RUNNER_TOKEN || env.GITHUB_TOKEN || "",
  githubWorkflow: env.GITHUB_RUNNER_WORKFLOW || "transcribe.yml",
  githubRef: env.GITHUB_RUNNER_REF || "main",
  githubTimeoutMs: Number(env.GITHUB_RUNNER_TIMEOUT_MS || 30 * 60_000),
  uv: env.UV_PATH || "uv",
  cacheDir: env.TRANSCRIPT_CACHE_DIR || join(homedir(), ".cache", "clerk"),
  /** Default cap on characters returned by get_transcript. */
  maxChars: Number(env.TRANSCRIPT_MAX_CHARS || 60000),
  /** Max ms a run_code call may take. */
  codeTimeoutMs: Number(env.CODE_TIMEOUT_MS || 600000),
};
