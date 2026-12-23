import { z } from "zod";
import { ClerkError } from "./canonical";
import type { User } from "./db";
import type { Env } from "./env";
import { segmentsToText } from "./format";
import type { Transcript } from "./types";

const capacity = { vcpus: 2, memory_gib: 4, disk_gib: 8 };
/** About 3.5 minutes of checks per call; then the user sends the link again to resume. */
const MAX_POLLS = 35;
const POLL_MS = 6000;
const fleetSchema = z.object({
  fleet_id: z.string().uuid(),
  nodes: z.array(
    z.object({
      name: z.string(),
      online: z.boolean(),
      arch: z.string(),
      oci: z.boolean(),
      internet_available: z.boolean(),
      free: z.object({ vcpus: z.number(), memory_gib: z.number(), disk_gib: z.number() }),
    }),
  ),
});
type Fleet = z.infer<typeof fleetSchema>;
interface Link {
  fleet_id: string;
  sealed_key: string;
}
interface PrivateJob {
  request_id: string;
  submission: string;
  job_id: string | null;
  body: string | null;
}

const encoder = new TextEncoder();
function bytes(encoded: string) {
  return Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
}
async function encryption(env: Env, user: User, fleet: string, iv: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", bytes(env.DISCOMP_KEY_SECRET!), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  return {
    key,
    params: { name: "AES-GCM", iv, additionalData: encoder.encode(JSON.stringify([user.id, user.google_sub, fleet])) },
  };
}
/** May this user use "Your machine" now: both settings are present, and the user is a pilot user while a pilot list is set. */
export function configured(env: Env) {
  return !!env.DISCOMP_KEY_SECRET && !!env.DISCOMP_IMAGE;
}
export function enabled(env: Env, user: { id: string }) {
  if (!configured(env)) return false;
  const pilot = env.DISCOMP_PILOT_USERS?.split(",").map((id) => id.trim()).filter(Boolean) ?? [];
  if (!pilot.length) return true;
  return pilot.includes(user.id);
}
export function linkFor(env: Env, user: User) {
  return env.DB.prepare("SELECT fleet_id,sealed_key FROM discomp_links WHERE user_id=?1").bind(user.id).first<Link>();
}
async function openKey(env: Env, user: User, link: Link) {
  const raw = bytes(link.sealed_key);
  const { params, key } = await encryption(env, user, link.fleet_id, raw.slice(0, 12));
  return new TextDecoder().decode(await crypto.subtle.decrypt(params, key, raw.slice(12)));
}
async function call(env: Env, user: User, token: string, path: string, body?: string): Promise<unknown> {
  const response = await fetch("https://api.discomp.cloud/v1/" + path, {
    method: body ? "POST" : "GET",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: "Bearer " + token,
      "Discomp-Google-Subject": user.google_sub,
      "Content-Type": "application/json",
    },
    body,
  });
  if (response.status === 401 || response.status === 403) {
    throw new ClerkError(
      "NOT_SIGNED_IN",
      `Connect a valid Discomp key for the same Google account at ${env.PUBLIC_URL}/own.`,
    );
  }
  if (!response.ok)
    throw new ClerkError(
      "FETCH_FAILED",
      `Discomp returned HTTP ${response.status}. Check your fleet at ${env.PUBLIC_URL}/own.`,
    );
  return response.json();
}
export async function connect(env: Env, user: User, token: string) {
  if (!/^dk_[a-z2-7]{48}$/.test(token)) throw new ClerkError("NOT_SIGNED_IN", "Enter a Discomp API key.");
  const fleet = fleetSchema.parse(await call(env, user, token, "fleet"));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const { params, key } = await encryption(env, user, fleet.fleet_id, iv);
  const sealed = new Uint8Array(await crypto.subtle.encrypt(params, key, encoder.encode(token)));
  const row = await env.DB.prepare(
    `INSERT INTO discomp_links(user_id,fleet_id,sealed_key) VALUES(?1,?2,?3)
    ON CONFLICT(user_id) DO UPDATE SET sealed_key=excluded.sealed_key WHERE fleet_id=excluded.fleet_id
    RETURNING fleet_id`,
  )
    .bind(user.id, fleet.fleet_id, btoa(String.fromCharCode(...iv, ...sealed)))
    .first();
  if (!row) throw new ClerkError("NOT_SIGNED_IN", "Disconnect the previous fleet first.");
}
export async function fleetStatus(env: Env, user: User, link: Link) {
  const token = await openKey(env, user, link);
  const fleet = fleetSchema.parse(await call(env, user, token, "fleet"));
  if (fleet.fleet_id !== link.fleet_id) throw new ClerkError("NOT_SIGNED_IN", "Reconnect Discomp.");
  return fleet;
}
export function eligible(node: Fleet["nodes"][number], image: string) {
  return (
    node.online &&
    node.oci &&
    node.internet_available &&
    image
      .split("@")[1]
      ?.split(",")
      .some((pin) => pin.startsWith(node.arch + "=sha256:")) &&
    node.free.vcpus >= capacity.vcpus &&
    node.free.memory_gib >= capacity.memory_gib &&
    node.free.disk_gib >= capacity.disk_gib
  );
}
const video = z.object({
  meta: z.object({
    id: z.string(),
    platform: z.string(),
    title: z.string(),
    duration: z.number().nonnegative().optional(),
    uploader: z.string().optional(),
    uploadDate: z.string().optional(),
  }),
  language: z.string().min(1),
  source: z.enum(["captions", "auto-captions", "whisper"]),
  segments: z
    .array(
      z
        .object({ start: z.number().nonnegative(), end: z.number().nonnegative(), text: z.string().trim().min(1) })
        .refine((s) => s.end >= s.start),
    )
    .min(1),
});
const jobId = z.string().regex(/^[1-9][0-9]*$/);
const result = z.discriminatedUnion("state", [
  z.object({ state: z.literal("queued") }),
  z.object({ state: z.literal("running") }),
  z.object({ state: z.literal("failed") }),
  z.object({
    state: z.literal("finished"),
    exit_code: z.number().int().nullable(),
    stdout: z.string(),
    stdout_truncated: z.boolean(),
  }),
]);

export async function privateTranscript(
  env: Env,
  user: User,
  cacheKey: string,
  url: URL,
  lang: string | undefined,
  maxSeconds: number,
) {
  if (!enabled(env, user)) return null;
  const link = await linkFor(env, user);
  if (!link) return null;
  if (lang && !/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(lang))
    throw new ClerkError("BAD_URL", "Use a language code such as en or hi.");
  const scope = [user.id, link.fleet_id, cacheKey];
  const lookup = () =>
    env.DB.prepare("SELECT * FROM private_jobs WHERE user_id=?1 AND fleet_id=?2 AND cache_key=?3")
      .bind(...scope)
      .first<PrivateJob>();
  let job = await lookup();
  if (!job) {
    const fleet = await fleetStatus(env, user, link);
    if (!fleet.nodes.some((n) => eligible(n, env.DISCOMP_IMAGE!))) return null;
    const requestId = crypto.randomUUID();
    const submission = JSON.stringify({
      request_id: requestId,
      image: env.DISCOMP_IMAGE,
      capacity,
      internet: true,
      timeout_seconds: 600,
      argv: ["clerk-job", url.href, ...(lang ? ["--lang", lang] : []), "--max-seconds", String(maxSeconds)],
      env: {
        PATH: "/opt/venv/bin:/usr/local/bin:/usr/bin:/bin",
        WHISPER_DEVICE: "cpu",
        WHISPER_COMPUTE_TYPE: "int8",
        HF_HUB_OFFLINE: "1",
      },
    });
    await env.DB.prepare(
      `INSERT INTO private_jobs(user_id,fleet_id,cache_key,request_id,submission)
      VALUES(?1,?2,?3,?4,?5) ON CONFLICT(user_id,fleet_id,cache_key) DO NOTHING`,
    )
      .bind(...scope, requestId, submission)
      .run();
    job = await lookup();
    if (!job) throw new ClerkError("NOT_SIGNED_IN", "Your Discomp link changed. Try again.");
  }
  if (job.body) return { transcript: JSON.parse(job.body) as Transcript, cacheHit: true };
  const token = await openKey(env, user, link);
  if (!job.job_id) {
    const reply = z.object({ job_id: jobId }).parse(await call(env, user, token, "jobs", job.submission));
    job.job_id = reply.job_id;
    await env.DB.prepare("UPDATE private_jobs SET job_id=?1 WHERE request_id=?2")
      .bind(reply.job_id, job.request_id)
      .run();
  }
  // A second MCP call resumes the same job, including after a client disconnect.
  // The free plan allows 50 outgoing requests per call: fleet + submit + at most MAX_POLLS checks.
  for (let poll = 0; poll < MAX_POLLS; poll++) {
    const state = result.parse(await call(env, user, token, "jobs/" + jobId.parse(job.job_id)));
    if (state.state === "queued" || state.state === "running") {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      continue;
    }
    if (state.state === "failed" || state.exit_code !== 0 || state.stdout_truncated) {
      await env.DB.prepare("DELETE FROM private_jobs WHERE request_id=?1").bind(job.request_id).run();
      if (state.state === "finished" && (state.stdout_truncated || state.exit_code === 65)) {
        throw new ClerkError("TOO_LONG", "The transcript exceeds the Discomp output limit. Try a shorter video.");
      }
      // Exit codes from src/job.ts.
      if (state.state === "finished" && state.exit_code === 66) {
        throw new ClerkError("NO_SPEECH", "No words found in this video. Music can obscure the vocals.");
      }
      if (state.state === "finished" && state.exit_code === 67) {
        throw new ClerkError("TOO_LONG", `This video is longer than your plan allows (${Math.floor(maxSeconds / 60)} min).`);
      }
      throw new ClerkError("FETCH_FAILED", "Your Discomp job failed. Check your machine and try again.");
    }
    let parsed: z.infer<typeof video>;
    try {
      parsed = video.parse(JSON.parse(state.stdout));
    } catch {
      // A terminal response cannot change. Let the next request start a fresh job.
      await env.DB.prepare("DELETE FROM private_jobs WHERE request_id=?1").bind(job.request_id).run();
      throw new ClerkError("FETCH_FAILED", "Your machine returned an invalid transcript. Try again.");
    }
    const transcript: Transcript = {
      ...parsed.meta,
      url: url.href,
      transcriptLang: parsed.language,
      source: parsed.source,
      segments: parsed.segments,
      text: segmentsToText(parsed.segments),
      fetchedAt: new Date().toISOString(),
    };
    await env.DB.prepare("UPDATE private_jobs SET body=?1,submission='' WHERE request_id=?2")
      .bind(JSON.stringify(transcript), job.request_id)
      .run();
    return { transcript, cacheHit: false };
  }
  throw new ClerkError("TIMEOUT", "Your machine is still working on this video. Send the link again in a minute to get the result.");
}
