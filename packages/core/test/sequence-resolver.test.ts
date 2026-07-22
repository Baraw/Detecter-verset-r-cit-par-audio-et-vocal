import { describe, expect, it } from "vitest";
import { resolveAnalyzeOptions, type AlignmentSegment, type AyahCandidate, type QuranVerseRecord } from "@quran-aligner/shared";
import { QuranIndex, resolveSequence, resolveSequenceDetailed } from "../src/index.js";

const records: QuranVerseRecord[] = [];
for (const [surah, count] of [[1, 7], [2, 300], [6, 165], [18, 50], [25, 80], [31, 30], [36, 20], [56, 50]] as const) {
  for (let ayah = 1; ayah <= count; ayah += 1) records.push({ surah, ayah, text: "" });
}
const quran = new QuranIndex(records);

function ayah(
  id: string,
  surah: number,
  verse: number,
  start: number,
  end: number,
  confidence = 0.9,
  candidates?: AyahCandidate[]
): AlignmentSegment {
  return {
    id,
    type: "ayah",
    surah,
    ayah: verse,
    start,
    end,
    confidence,
    confidenceLevel: confidence >= 0.85 ? "high" : "medium",
    source: "detected",
    boundaryStatus: "estimated",
    candidates
  };
}

function special(id: string, label: "takbir" | "amin", start: number, end: number): AlignmentSegment {
  return { id, type: "special", label, start, end, source: "detected" };
}

describe("resolveSequence — verrouillage strict par épisode", () => {
  it("ne publie jamais 56 entre 2:125 et 2:126 sans rupture", () => {
    const options = resolveAnalyzeOptions({ searchMode: "automatic", sequence: { strategy: "continuous" } });
    const result = resolveSequence([
      ayah("a", 2, 125, 0, 8, 0.92),
      ayah("b", 56, 40, 8, 16, 0.89, [
        { surah: 56, ayah: 40, confidence: 0.89 },
        { surah: 2, ayah: 125, confidence: 0.82 },
        { surah: 2, ayah: 126, confidence: 0.80 }
      ]),
      ayah("c", 2, 126, 16, 24, 0.91)
    ], options, quran);
    expect(result.some((segment) => segment.type === "ayah" && segment.surah === 56)).toBe(false);
    expect(result[1]).toMatchObject({ lockedSurah: 2 });
  });

  it("conserve la sourate 6 malgré plusieurs candidats acoustiques hors contexte", () => {
    const options = resolveAnalyzeOptions({ searchMode: "automatic", sequence: { strategy: "continuous" } });
    const result = resolveSequenceDetailed([
      ayah("a", 6, 160, 0, 8, 0.96),
      ayah("b", 25, 74, 8, 16, 0.90, [{ surah: 6, ayah: 161, confidence: 0.78 }]),
      ayah("c", 1, 2, 16, 24, 0.88, [{ surah: 6, ayah: 162, confidence: 0.76 }]),
      ayah("d", 2, 225, 24, 32, 1, [
        { surah: 2, ayah: 225, confidence: 1 },
        { surah: 31, ayah: 24, confidence: 1 },
        { surah: 6, ayah: 163, confidence: 0.74 }
      ]),
      ayah("e", 6, 164, 32, 40, 0.94)
    ], options, quran);
    const publishedSurahs = result.segments
      .filter((segment): segment is Extract<AlignmentSegment, { type: "ayah" }> => segment.type === "ayah")
      .map((segment) => segment.surah);
    expect(new Set(publishedSurahs)).toEqual(new Set([6]));
    expect(result.diagnostics.surahLockCount).toBe(1);
  });

  it("autorise une nouvelle sourate après la Fātiḥah", () => {
    const options = resolveAnalyzeOptions({ searchMode: "automatic", sequence: { strategy: "salah" } });
    const result = resolveSequence([
      ayah("f1", 1, 5, 0, 6, 0.92),
      ayah("f2", 1, 6, 6, 12, 0.93),
      ayah("f3", 1, 7, 12, 19, 0.94),
      special("amin", "amin", 19, 21),
      ayah("s1", 6, 160, 21, 30, 0.95),
      ayah("s2", 6, 161, 30, 40, 0.94)
    ], options, quran);
    expect(result.filter((segment) => segment.type === "ayah").map((segment) => segment.surah)).toEqual([1, 1, 1, 6, 6]);
  });

  it("ne traite pas des candidats tous égaux à 1 comme une certitude", () => {
    const options = resolveAnalyzeOptions({ searchMode: "automatic", sequence: { strategy: "continuous" } });
    const result = resolveSequence([
      ayah("a", 2, 125, 0, 8, 0.92),
      ayah("amb", 2, 225, 8, 12, 1, [
        { surah: 2, ayah: 225, confidence: 1 },
        { surah: 31, ayah: 24, confidence: 1 },
        { surah: 56, ayah: 40, confidence: 1 }
      ]),
      ayah("c", 2, 126, 12, 20, 0.91)
    ], options, quran);
    expect(result[1]?.type === "unmatched" || (result[1]?.type === "ayah" && result[1].surah === 2)).toBe(true);
    if (result[1]?.type === "ayah") expect(result[1].confidence).toBeLessThan(1);
  });

  it("conserve un changement en profil libre", () => {
    const options = resolveAnalyzeOptions({ searchMode: "automatic", sequence: { strategy: "free" } });
    const result = resolveSequence([
      ayah("a", 36, 12, 0, 4),
      ayah("b", 18, 47, 10, 14)
    ], options, quran);
    expect(result[1]).toMatchObject({ type: "ayah", surah: 18, ayah: 47 });
  });
});
