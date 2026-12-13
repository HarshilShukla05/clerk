import { randomUUID } from "node:crypto";
import { config } from "./config.js";
import type { Transcript } from "./types.js";
import { unzip } from "./unzip.js";

const API = (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function gh(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${config.githubToken}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  if (!res.ok) {
    const text = (await res.text()).slice(0, 400);
    throw new Error(`GitHub API ${init.method ?? "GET"} ${path} failed: HTTP ${res.status} ${text}`);
  }
  return res;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

async function failureLog(runId: number): Promise<string> {
  try {
    const jobs: Json = await (await gh(`/repos/${config.githubRepo}/actions/runs/${runId}/jobs`)).json();
    const job = jobs.jobs?.find((j: Json) => j.conclusion === "failure") ?? jobs.jobs?.[0];
    if (!job) return "";
    const log = await (await gh(`/repos/${config.githubRepo}/actions/jobs/${job.id}/logs`)).text();
    return log
      .split("\n")
      .map((l) => l.replace(/^\S+Z /, ""))
      .filter((l) => l.trim() && !l.startsWith("##[group]") && !l.startsWith("##[endgroup]"))
      .slice(-25)
      .join("\n");
  } catch {
    return "";
  }
}

/**
 * Run the whole pipeline (yt-dlp + captions or GPU Whisper) on the self-hosted runner:
 * dispatch the workflow, wait for its run, then read transcript.json from the run's artifact.
 */
export async function transcriptViaGithub(
  url: string,
  opts: { lang?: string; mode?: string; refresh?: boolean },
  log: (m: string) => void,
): Promise<Transcript> {
  if (!config.githubRepo || !config.githubToken) {
    throw new Error("TRANSCRIBE_BACKEND=github needs GITHUB_RUNNER_REPO (owner/repo) and GITHUB_RUNNER_TOKEN.");
  }
  const repo = config.githubRepo;
  const id = randomUUID().slice(0, 8);
  const title = `transcribe ${id}`;
  const since = new Date(Date.now() - 60_000).toISOString();

  log(`Starting a GPU runner job on ${repo} (${id})`);
  await gh(`/repos/${repo}/actions/workflows/${config.githubWorkflow}/dispatches`, {
    method: "POST",
    body: JSON.stringify({
      ref: config.githubRef,
      inputs: { url, lang: opts.lang ?? "", mode: opts.mode ?? "auto", refresh: opts.refresh ? "true" : "false", request_id: id },
    }),
  });

  const artifactName = `transcript-${id}`;
  const findArtifact = async (runId: number): Promise<Json> => {
    const arts: Json = await (await gh(`/repos/${repo}/actions/runs/${runId}/artifacts`)).json();
    return arts.artifacts?.find((a: Json) => a.name === artifactName) ?? null;
  };

  const deadline = Date.now() + config.githubTimeoutMs;
  let run: Json = null;
  let art: Json = null;
  let lastStatus = "";
  while (Date.now() < deadline) {
    await sleep(run ? 4000 : 2500);
    if (!run) {
      const list: Json = await (
        await gh(`/repos/${repo}/actions/workflows/${config.githubWorkflow}/runs?event=workflow_dispatch&created=>=${since}&per_page=30`)
      ).json();
      run = list.workflow_runs?.find((r: Json) => r.display_title === title || r.name === title) ?? null;
      if (!run) continue;
    } else {
      run = await (await gh(`/repos/${repo}/actions/runs/${run.id}`)).json();
    }
    if (run.status !== lastStatus) {
      lastStatus = run.status;
      log(`Runner job ${run.status}: ${run.html_url}`);
    }
    if (run.status === "completed") break;
    // The artifact exists before the run ends (post-job cleanup can be slow). Take it as soon as it is there.
    if (run.status === "in_progress" && (art = await findArtifact(run.id))) break;
  }
  if (!art && (!run || run.status !== "completed")) {
    throw new Error(
      `The runner job did not finish in ${Math.round(config.githubTimeoutMs / 60000)} min.` +
        (run ? ` See ${run.html_url}` : " No run appeared. Is the workflow on the default branch, and is the runner online?"),
    );
  }
  if (!art && run.conclusion !== "success") {
    const tail = await failureLog(run.id);
    throw new Error(`The runner job ended with "${run.conclusion}". ${run.html_url}${tail ? `\n\nLast log lines:\n${tail}` : ""}`);
  }

  art ??= await findArtifact(run.id);
  if (!art) throw new Error(`The run finished, but it has no transcript artifact. ${run.html_url}`);
  const zip = Buffer.from(await (await gh(art.archive_download_url)).arrayBuffer());
  const file = unzip(zip).get("transcript.json");
  if (!file) throw new Error("The artifact has no transcript.json.");
  // Delete the artifact: it is in our cache now.
  gh(`/repos/${repo}/actions/artifacts/${art.id}`, { method: "DELETE" }).catch(() => {});
  return JSON.parse(file.toString("utf8")) as Transcript;
}
