import { describe, expect, it } from "vitest";
import { cleanSegments } from "../../src/nodestt";

const seg = (text: string, extra: Record<string, number> = {}) => ({ start: 0, end: 1, text, no_speech_prob: 0.1, avg_logprob: -0.3, compression_ratio: 1.4, ...extra });

describe("cleanSegments", () => {
  it("keeps normal speech in both passes", () => {
    expect(cleanSegments([seg(" Tip one: write the hook last. ")], false).map((s) => s.text)).toEqual(["Tip one: write the hook last."]);
    expect(cleanSegments([seg("Tip one: write the hook last.")], true)).toHaveLength(1);
  });
  it("drops the music hallucination seen live", () => {
    expect(cleanSegments([seg("Thank you."), seg("Thank you."), seg("Thank you.")], true)).toEqual([]);
  });
  it("drops a short phrase looped over and over", () => {
    expect(cleanSegments([seg("I'm a child, I'm a child, I'm a child, I'm a child")], true)).toEqual([]);
  });
  it("drops low-confidence pieces in the music retry", () => {
    expect(cleanSegments([seg("real words here please", { no_speech_prob: 0.9 }), seg("more words", { avg_logprob: -1.6 })], true)).toEqual([]);
  });
  it("keeps sung lines that vary", () => {
    const out = cleanSegments([seg("Can we pretend that airplanes in the night sky"), seg("are like shooting stars, I could really use a wish")], true);
    expect(out).toHaveLength(2);
  });
  it("first pass does not apply the strict rules", () => {
    expect(cleanSegments([seg("Thank you.")], false)).toHaveLength(1);
  });
});
