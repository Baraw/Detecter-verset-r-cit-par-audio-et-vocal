import { describe, expect, it } from "vitest";
import { estimateAyahPosition } from "../src/ayah-position.js";

describe("ayah partial position", () => {
  it("locates a middle fragment inside a verse", () => {
    const position = estimateAyahPosition("kalimaati rabbi", {
      surah: 18,
      ayah: 109,
      phoneme_words: ["qul", "law", "kaana", "albahru", "midaadan", "likalimaati", "rabbi", "lanafida"]
    });
    expect(position).toBeDefined();
    expect(position!.startRatio).toBeGreaterThan(0.4);
    expect(position!.endRatio).toBeLessThanOrEqual(1);
  });
});
