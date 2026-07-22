import { QuranAlignerError } from "./errors.js";
import type { AnalysisLimits, AnalyzeOptions, AyahRange } from "./types.js";

export function assertSurah(value: number, field = "surah"): void {
  if (!Number.isInteger(value) || value < 1 || value > 114) {
    throw new QuranAlignerError("INVALID_OPTIONS", `${field} doit être compris entre 1 et 114.`);
  }
}

export function assertAyah(value: number, field = "ayah"): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new QuranAlignerError("INVALID_OPTIONS", `${field} doit être un entier positif.`);
  }
}

export function validateRange(range: AyahRange): void {
  assertSurah(range.surah, "range.surah");
  assertAyah(range.fromAyah, "range.fromAyah");
  assertAyah(range.toAyah, "range.toAyah");
  if (range.fromAyah > range.toAyah) {
    throw new QuranAlignerError("INVALID_OPTIONS", "fromAyah doit être inférieur ou égal à toAyah.");
  }
}

export function validateAnalyzeOptions(options: AnalyzeOptions): void {
  if (!options?.searchMode) {
    throw new QuranAlignerError("INVALID_OPTIONS", "searchMode est obligatoire.");
  }

  if (options.searchMode === "single-surah") {
    if (options.surah == null) {
      throw new QuranAlignerError("INVALID_OPTIONS", "Une sourate est requise en mode single-surah.");
    }
    assertSurah(options.surah);
  }

  if (["restricted-surahs", "known-sequence"].includes(options.searchMode)) {
    if (!options.surahs?.length) {
      throw new QuranAlignerError("INVALID_OPTIONS", "Une liste de sourates est requise.");
    }
    for (const surah of options.surahs) assertSurah(surah);
  }

  if (options.searchMode === "restricted-ranges") {
    if (!options.ranges?.length) {
      throw new QuranAlignerError("INVALID_OPTIONS", "Au moins une plage de versets est requise.");
    }
    for (const range of options.ranges) validateRange(range);
  }
}

export function validateFileLimits(
  file: { size: number; name?: string },
  durationSeconds: number | undefined,
  limits: AnalysisLimits
): void {
  if (file.size > limits.maxFileSizeBytes) {
    throw new QuranAlignerError(
      "FILE_TOO_LARGE",
      `Le fichier dépasse la limite de ${Math.round(limits.maxFileSizeBytes / 1024 / 1024)} Mo.`,
      { recoverable: true }
    );
  }
  if (durationSeconds != null && durationSeconds > limits.maxDurationSeconds) {
    throw new QuranAlignerError(
      "AUDIO_TOO_LONG",
      `L'audio dépasse la limite de ${Math.round(limits.maxDurationSeconds / 60)} minutes.`,
      { recoverable: true }
    );
  }
}
