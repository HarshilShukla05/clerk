import { SUPPORTED_SITES } from "./canonical";

export const serviceErrors = new Set([
  "INTERNAL", "NO_NODES", "BUSY", "TIMEOUT", "DISPATCH_INTERRUPTED", "FETCH_FAILED", "STT_FAILED", "STT_UNAVAILABLE",
]);

export interface RequestSample {
  url: string | null;
  ok: number;
  error_code: string | null;
  created_at: number;
}

// Group by supported service. Never include account details, arbitrary
// subdomains, URL paths, query strings or transcript content in the summary.
function site(url: string | null) {
  try {
    const host = new URL(url || "").hostname;
    return SUPPORTED_SITES.find(s => host === s || host.endsWith("." + s)) ?? "Other";
  } catch {
    return "Other";
  }
}

export function elevated(failures: number, attempts: number) {
  return failures >= 3 && failures >= attempts * 0.25;
}

export function reviewFailures(rows: RequestSample[], now: number) {
  const groups = new Map<string, { site: string; code: string; count: number; previous: number }>();
  let failures = 0;
  let attempts = 0;
  for (const row of rows) {
    const code = row.error_code || "UNKNOWN";
    const age = now - row.created_at;
    if (age < 900 && (row.ok || serviceErrors.has(code))) {
      attempts++;
      if (!row.ok) failures++;
    }
    if (row.ok || age >= 7 * 86400) continue;
    const name = site(row.url);
    const key = name + "|" + code;
    const group = groups.get(key) ?? { site: name, code, count: 0, previous: 0 };
    if (age < 86400) group.count++;
    else group.previous++;
    groups.set(key, group);
  }
  return {
    attempts,
    failures,
    elevated: elevated(failures, attempts),
    patterns: [...groups.values()].filter(g => g.count).sort((a, b) => b.count - a.count),
  };
}
