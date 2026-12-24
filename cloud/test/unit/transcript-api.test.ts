import { beforeEach, expect, it, vi } from "vitest";
import { handleApi } from "../../src/api";
import type { Env } from "../../src/env";
import { getTranscript } from "../../src/service";
import { sessionCookie } from "../../src/session";
import type { Transcript } from "../../src/types";

vi.mock("../../src/service", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/service")>(),
  getTranscript: vi.fn(),
}));

const env = { PUBLIC_URL: "https://clerk.test", SESSION_SECRET: "fixture-session-secret" } as Env;
const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;
const transcript: Transcript = {
  id: "fixture", url: "https://youtu.be/fixture", title: "Fixture", platform: "YouTube",
  text: "Synthetic speech.", segments: [{ start: 1.125, end: 3.25, text: "Synthetic speech." }],
  source: "captions", fetchedAt: "2026-12-24T00:00:00Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getTranscript).mockResolvedValue({ transcript, cacheHit: true });
});

async function call(body: Record<string, unknown>, options: { signedIn?: boolean; query?: string; origin?: string } = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json", "X-Clerk-App": "1" };
  if (options.signedIn !== false) headers.Cookie = (await sessionCookie(env, "fixture-user")).split(";")[0];
  if (options.origin) headers.Origin = options.origin;
  return (await handleApi(new Request(env.PUBLIC_URL + "/api/transcript" + (options.query || ""), {
    method: "POST", headers, body: JSON.stringify({ url: transcript.url, ...body }),
  }), env, ctx, "/api/transcript"))!;
}

it("returns original cues only when requested, with one existing transcript call", async () => {
  const response = await call({ include_segments: true });
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toMatchObject({ text: transcript.text, segments: transcript.segments });
  expect(getTranscript).toHaveBeenCalledExactlyOnceWith(env, ctx, "fixture-user", transcript.url, { lang: undefined });
});

it.each([{}, { include_segments: false }, { include_segments: "true" }])("keeps the existing compact API response: %j", async body => {
  const response = await call(body);
  const value = await response.json() as Record<string, unknown>;
  expect(value.text).toBe(transcript.text);
  expect(value).not.toHaveProperty("segments");
});

it("preserves the plain-text API even when segments are requested", async () => {
  expect(await (await call({ include_segments: true }, { query: "?format=text" })).text()).toBe(transcript.text);
});

it("requires the same authentication and origin checks for cues", async () => {
  expect((await call({ include_segments: true }, { signedIn: false })).status).toBe(401);
  expect((await call({ include_segments: true }, { origin: "https://other.example" })).status).toBe(401);
  expect(getTranscript).not.toHaveBeenCalled();
});
