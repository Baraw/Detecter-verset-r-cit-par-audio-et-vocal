import { describe, expect, it } from "vitest";
import { resolveAnalyzeOptions, type AlignmentSegment, type QuranVerseRecord } from "@quran-aligner/shared";
import { inferSequentialGaps, mergeInferredBridges, QuranIndex } from "../src/index.js";

const quran = new QuranIndex([
  { surah: 6, ayah: 164, text: "" },
  { surah: 6, ayah: 165, text: "" }
] as QuranVerseRecord[]);

function verse(id: string, ayah: number, start: number, end: number): AlignmentSegment {
  return {
    id,
    type: "ayah",
    surah: 6,
    ayah,
    start,
    end,
    confidence: 0.9,
    confidenceLevel: "high",
    source: "detected",
    boundaryStatus: "estimated"
  };
}

describe("ponts contextuels", () => {
  it("déduit la même āyah uniquement lorsque les deux ancrages sont identiques", () => {
    const options = resolveAnalyzeOptions({ searchMode: "automatic" });
    const segments: AlignmentSegment[] = [
      verse("a", 164, 0, 5),
      { id: "gap", type: "unmatched", start: 5, end: 8, reason: "partial-ayah" },
      verse("b", 164, 8, 13)
    ];
    const inferred = inferSequentialGaps(segments, options, quran);
    expect(inferred[1]).toMatchObject({ type: "ayah", surah: 6, ayah: 164, transitionReason: "same-ayah-bridge" });
  });

  it("ne fusionne pas deux segments simplement parce qu’ils sont déduits", () => {
    const left = { ...verse("a", 164, 0, 5), source: "inferred" as const };
    const right = { ...verse("b", 164, 5, 10), source: "inferred" as const };
    expect(mergeInferredBridges([left, right])).toHaveLength(2);
  });
});
