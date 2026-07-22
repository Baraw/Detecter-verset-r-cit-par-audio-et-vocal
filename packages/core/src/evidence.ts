import {
  clamp,
  type AyahReference,
  type RawEvidence,
  type ResolvedAnalyzeOptions,
  type SpecialLabel
} from "@quran-aligner/shared";
import type { QuranPrediction } from "./contracts.js";
import { QuranIndex } from "./quran-index.js";

export interface AcceptedEvidence extends RawEvidence {
  refs: AyahReference[];
  signature: string;
  kind: "ayah" | "special";
  specialLabel?: SpecialLabel;
}

function refAllowed(ref: AyahReference, options: ResolvedAnalyzeOptions): boolean {
  switch (options.searchMode) {
    case "single-surah":
      return ref.surah === options.surah;
    case "restricted-surahs":
    case "known-sequence":
      return options.surahs.includes(ref.surah);
    case "restricted-ranges":
      return options.ranges.some(
        (range) =>
          range.surah === ref.surah &&
          ref.ayah >= range.fromAyah &&
          ref.ayah <= range.toAyah
      );
    case "automatic":
    default:
      return true;
  }
}

export function predictionToEvidence(
  prediction: QuranPrediction,
  start: number,
  end: number,
  options: ResolvedAnalyzeOptions,
  quran: QuranIndex,
  metadata: { pass?: "primary" | "rescue"; scaleSeconds?: number } = {}
): AcceptedEvidence {
  const score = clamp(Number.isFinite(prediction.score) ? prediction.score : 0);
  const raw: AcceptedEvidence = {
    start,
    end,
    surah: prediction.surah,
    ayah: prediction.ayah,
    ayahEnd: prediction.ayahEnd,
    score,
    transcript: prediction.transcript,
    candidates: prediction.candidates,
    accepted: false,
    refs: [],
    signature: "",
    kind: "ayah",
    pass: metadata.pass ?? "primary",
    scaleSeconds: metadata.scaleSeconds,
    position: prediction.position,
    tokenCount: prediction.tokenCount,
    timeSteps: prediction.timeSteps,
    specialLabel: prediction.specialLabel
  };

  if (
    prediction.specialLabel &&
    (prediction.specialConfidence ?? 0) >= options.confidence.specialPhrase
  ) {
    raw.kind = "special";
    raw.specialLabel = prediction.specialLabel;
    raw.signature = `special:${prediction.specialLabel}`;
    raw.score = clamp(prediction.specialConfidence ?? score);
    raw.accepted = true;
    return raw;
  }

  if (!quran.has(prediction.surah, prediction.ayah)) {
    raw.rejectionReason = prediction.transcript?.trim() ? "partial-or-non-quran" : "unknown-reference";
    return raw;
  }
  const acceptanceThreshold = metadata.pass === "rescue"
    ? Math.min(options.confidence.minimumAccepted, options.confidence.rescueMinimum)
    : options.confidence.minimumAccepted;
  if (score < acceptanceThreshold) {
    raw.rejectionReason = "below-threshold";
    return raw;
  }

  const ayahEnd = prediction.ayahEnd ?? prediction.ayah;
  const refs = quran.range(prediction.surah, prediction.ayah, ayahEnd);
  if (!refs.length || refs.length > options.maxAyahsPerSharedInterval) {
    raw.rejectionReason = "invalid-span";
    return raw;
  }
  if (!refs.every((ref) => refAllowed(ref, options))) {
    raw.rejectionReason = "outside-expected-range";
    return raw;
  }

  raw.refs = refs;
  raw.signature = refs.map((ref) => `${ref.surah}:${ref.ayah}`).join("+");
  raw.accepted = true;
  return raw;
}
