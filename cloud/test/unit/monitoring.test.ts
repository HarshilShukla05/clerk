import { expect, it } from "vitest";
import { reviewFailures } from "../../src/monitoring";

const now = 1_800_000_000;
const request = (error_code: string | null, age = 0) => ({
  ok: error_code === null ? 1 : 0, created_at: now - age,
  url: "https://private-subdomain.instagram.com/reel/id/?igsh=private", error_code,
});

it("groups daily failures without URLs and distinguishes prior activity", () => {
  const result = reviewFailures([
    request("NO_SPEECH"), request("NO_SPEECH", 86400), request("NO_SPEECH", 7 * 86400),
    request("LOGIN_REQUIRED", 90000), request(null),
  ], now);
  expect(result.patterns).toEqual([{ site: "instagram.com", code: "NO_SPEECH", count: 1, previous: 1 }]);
  expect(result.elevated).toBe(false);
  expect(result.attempts).toBe(1);
});

it("flags sustained service errors and clears on recovery or expiry", () => {
  const bad = [request("DISPATCH_INTERRUPTED"), request("NO_NODES"), request("STT_FAILED")];
  expect(reviewFailures([], now).elevated).toBe(false);
  expect(reviewFailures(bad.slice(0, 2), now).elevated).toBe(false);
  expect(reviewFailures(bad, now).elevated).toBe(true);
  expect(reviewFailures([...bad, ...Array(10).fill(request(null))], now).elevated).toBe(false);
  expect(reviewFailures(bad, now + 900).elevated).toBe(false);
});
