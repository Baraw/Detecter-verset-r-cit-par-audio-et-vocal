import { describe, expect, it } from "vitest";
import { detectAdaptiveActivityRegions } from "../src/activity.js";
import { DEFAULT_ADAPTIVE_ACTIVITY_OPTIONS } from "@quran-aligner/shared";

describe("adaptive activity detection", () => {
  it("ignores a stable background noise and keeps louder speech islands", () => {
    const sampleRate = 1000;
    const audio = new Float32Array(sampleRate * 10);
    for (let index = 0; index < audio.length; index += 1) audio[index] = 0.0025 * Math.sin(index * 0.15);
    for (let index = sampleRate * 2; index < sampleRate * 4; index += 1) audio[index] = (audio[index] ?? 0) + 0.04 * Math.sin(index * 0.32);
    for (let index = sampleRate * 7; index < sampleRate * 9; index += 1) audio[index] = (audio[index] ?? 0) + 0.035 * Math.sin(index * 0.29);

    const result = detectAdaptiveActivityRegions(audio, sampleRate, {
      ...DEFAULT_ADAPTIVE_ACTIVITY_OPTIONS,
      frameSeconds: 0.05,
      paddingSeconds: 0,
      minimumSilenceSeconds: 0.3,
      mergeGapSeconds: 0
    });

    expect(result.noiseFloorRms).toBeGreaterThan(0);
    expect(result.speechThresholdRms).toBeGreaterThan(result.noiseFloorRms);
    expect(result.regions.length).toBe(2);
    expect(result.skippedDuration).toBeGreaterThan(4);
  });
});
