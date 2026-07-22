import { describe, expect, it } from "vitest";
import { inferSequentialGaps, mergeInferredBridges } from "../src/inference.js";
import { QuranIndex } from "../src/quran-index.js";
import { resolveAnalyzeOptions, type AlignmentSegment } from "@quran-aligner/shared";

const ayah = (id: string, verse: number, start: number, end: number): AlignmentSegment => ({
  id, type: "ayah", surah: 6, ayah: verse, start, end,
  confidence: 0.9, confidenceLevel: "high", source: "detected", boundaryStatus: "estimated"
});

describe("same ayah bridge", () => {
  it("assigns an unknown middle portion to the same ayah and merges it", () => {
    const options = resolveAnalyzeOptions({ searchMode: "automatic" });
    const quran = new QuranIndex([{ surah: 6, ayah: 164 }]);
    const inferred = inferSequentialGaps([
      ayah("a", 164, 0, 5),
      { id: "b", type: "unmatched", start: 5, end: 9, reason: "partial-ayah" },
      ayah("c", 164, 9, 14)
    ], options, quran);
    expect(inferred[1]).toMatchObject({ type: "ayah", surah: 6, ayah: 164, transitionReason: "same-ayah-bridge" });
    const merged = mergeInferredBridges(inferred);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ type: "ayah", start: 0, end: 14 });
  });
});
