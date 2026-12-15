/**
 * Clerk is free. The limits come from the hardware: one consumer GPU (GTX 1650, 4 GB) that
 * transcribes about 8 one-minute reels a minute (docs/gpu-loadtest-trinity.md).
 * Videos that are already cached cost nothing, so they do not count.
 */
export interface Plan {
  id: "free";
  name: string;
  /** New (not cached) videos per person per UTC day. */
  dailyTranscripts: number;
  maxDurationSec: number;
}

export const FREE: Plan = { id: "free", name: "Free", dailyTranscripts: 30, maxDurationSec: 15 * 60 };

export function planFor(_plan?: string | null, _planUntil?: number | null): Plan {
  return FREE;
}

/** The usage period: one UTC day. */
export function currentPeriod(d = new Date()): string {
  return d.toISOString().slice(0, 10); // YYYY-MM-DD, UTC
}
