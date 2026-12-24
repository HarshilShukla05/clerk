import { z } from "zod";

const common = { schema_version: z.literal(1), ok: z.literal(true) };
const error = z.object({ code: z.string().nullable(), message: z.string().nullable() });
export const transcriptSchema = z.object({
  ...common,
  transcript: z.object({
    url: z.string(), title: z.string(), uploader: z.string().nullable(), platform: z.string(),
    source: z.enum(["captions", "auto-captions", "whisper"]), language: z.string().nullable(),
    duration_seconds: z.number().nullable(), fetched_at: z.string(),
  }),
  page: z.object({
    text: z.string(), offset: z.number().int().nonnegative(), next_offset: z.number().int().nonnegative().nullable(),
    total_chars: z.number().int().nonnegative(), timestamps: z.boolean(),
  }),
});

export const searchSchema = z.object({
  ...common, url: z.string(), title: z.string(), query: z.string(),
  hits: z.array(z.object({ time: z.string(), start: z.number(), text: z.string() })),
  limit: z.literal(20),
});

export const batchSchema = z.object({
  ...common,
  batch_id: z.string(), status: z.enum(["listing", "running", "done", "failed"]),
  counts: z.object({ total: z.number().int(), done: z.number().int(), working: z.number().int(), failed: z.number().int(), skipped: z.number().int() }),
  error: error.nullable(), note: z.string().nullable(),
  start: z.number().int().nonnegative(), next_start: z.number().int().nonnegative().nullable(),
  poll_after_seconds: z.number().int().positive().nullable(),
  items: z.array(z.object({
    index: z.number().int(), url: z.string(), title: z.string().nullable(),
    status: z.enum(["pending", "running", "done", "failed", "skipped"]),
    text: z.string().nullable(), truncated: z.boolean(), source: z.string().nullable(), error: error.nullable(),
  })),
});

export const accountSchema = z.object({
  ...common, email: z.string(), plan: z.enum(["free", "pro"]), plan_name: z.string(),
  used: z.number(), left: z.number(), limit: z.number(), max_duration_seconds: z.number(), account_url: z.string(),
});

/** Object roots work with both the 2025 and 2026 MCP protocol generations. */
export function success<T extends object>(text: string, data: T) {
  return {
    content: [{ type: "text" as const, text }],
    structuredContent: { schema_version: 1 as const, ok: true as const, ...data },
  };
}
