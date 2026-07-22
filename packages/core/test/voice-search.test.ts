import { describe, expect, it } from "vitest";
import {
  normalizeArabicForSearch,
  refineVoiceTranscriptForQuranSearch,
  searchQuranByTranscript
} from "../src/voice-search.js";

const quran = [
  { surah: 1, ayah: 1, text_uthmani: "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ" },
  { surah: 2, ayah: 255, text_uthmani: "اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ" },
  { surah: 112, ayah: 1, text_uthmani: "قُلْ هُوَ اللَّهُ أَحَدٌ" }
];

describe("voice search", () => {
  it("normalise les variantes arabes", () => {
    expect(normalizeArabicForSearch("إِلَٰهَ")).toBe("اله");
  });

  it("retrouve un fragment au milieu d’un verset", () => {
    const result = searchQuranByTranscript("لا إله إلا هو", quran, { resultCount: 3 });
    expect(result[0]?.surah).toBe(2);
    expect(result[0]?.ayah).toBe(255);
    expect(result[0]?.score).toBeGreaterThan(0.7);
  });

  it("respecte la restriction de sourate", () => {
    const result = searchQuranByTranscript("هو الله", quran, { surahs: [112] });
    expect(result).toHaveLength(1);
    expect(result[0]?.surah).toBe(112);
  });
  it("respecte une liste de références verrouillées", () => {
    const result = searchQuranByTranscript("هو الله", quran, {
      allowedRefs: [{ surah: 2, ayah: 255 }]
    });
    expect(result.every((item) => item.surah === 2 && item.ayah === 255)).toBe(true);
  });

  it("écarte un court suffixe halluciné lorsqu’il dégrade la correspondance", () => {
    const refined = refineVoiceTranscriptForQuranSearch(
      "الله لا اله الا هو الحي القيوم والمسلم",
      quran,
      { resultCount: 3 }
    );
    expect(refined.transcript).toBe("الله لا اله الا هو الحي القيوم");
    expect(refined.removedTail).toBe("والمسلم");
  });

});
