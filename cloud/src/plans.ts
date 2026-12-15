export interface Plan {
  id: "free" | "pro";
  name: string;
  monthlyTranscripts: number;
  maxDurationSec: number;
  priceLabel: string;
}

/** Change limits here. Prices are set in the payment provider; priceLabel is only display text. */
export const PLANS: Record<Plan["id"], Plan> = {
  free: { id: "free", name: "Free", monthlyTranscripts: 25, maxDurationSec: 10 * 60, priceLabel: "$0" },
  pro: { id: "pro", name: "Pro", monthlyTranscripts: 1000, maxDurationSec: 3 * 60 * 60, priceLabel: "$5 / month" },
};

export function planFor(plan: string | null | undefined, planUntil?: number | null): Plan {
  if (plan === "pro" && (!planUntil || planUntil * 1000 > Date.now())) return PLANS.pro;
  return PLANS.free;
}

export function currentPeriod(d = new Date()): string {
  return d.toISOString().slice(0, 7); // YYYY-MM, UTC
}
