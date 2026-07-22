import { describe, expect, it } from "vitest";
import { detectActivityRegions } from "../src/activity.js";

describe("activity detection", () => {
  it("removes a long silence while preserving the original time axis", () => {
    const sampleRate = 100;
    const audio = new Float32Array(sampleRate * 10);
    audio.fill(0.2, 0, sampleRate * 2);
    audio.fill(0.2, sampleRate * 6, sampleRate * 10);

    const result = detectActivityRegions(audio, sampleRate, {
      frameSeconds: 0.25,
      threshold: 0.01,
      minimumSilenceSeconds: 1,
      paddingSeconds: 0,
      mergeGapSeconds: 0
    });

    expect(result.regions).toEqual([
      { start: 0, end: 2 },
      { start: 6, end: 10 }
    ]);
    expect(result.skippedDuration).toBe(4);
  });
});
