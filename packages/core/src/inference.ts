import {
  clamp,
  type AlignmentSegment,
  type AyahGroupSegment,
  type AyahReference,
  type AyahSegment,
  type ResolvedAnalyzeOptions
} from "@quran-aligner/shared";
import { QuranIndex } from "./quran-index.js";

function lastRef(segment: AyahSegment | AyahGroupSegment): AyahReference {
  return segment.type === "ayah" ? { surah: segment.surah, ayah: segment.ayah } : segment.ayahs.at(-1)!;
}

function firstRef(segment: AyahSegment | AyahGroupSegment): AyahReference {
  return segment.type === "ayah" ? { surah: segment.surah, ayah: segment.ayah } : segment.ayahs[0]!;
}

function isAyahLike(segment: AlignmentSegment): segment is AyahSegment | AyahGroupSegment {
  return segment.type === "ayah" || segment.type === "ayah-group";
}

function level(confidence: number, options: ResolvedAnalyzeOptions): "high" | "medium" | "low" {
  return confidence >= options.confidence.high
    ? "high"
    : confidence >= options.confidence.medium
      ? "medium"
      : "low";
}

function bridgeConfidence(previous: AyahSegment | AyahGroupSegment, next: AyahSegment | AyahGroupSegment): number {
  return clamp(Math.min(previous.confidence, next.confidence) * 0.9);
}

/**
 * Complète les lacunes selon trois règles distinctes :
 * 1) même verset autour de la lacune ;
 * 2) frontière entre deux versets consécutifs ;
 * 3) versets manquants dans une suite.
 */
export function inferSequentialGaps(
  segments: AlignmentSegment[],
  options: ResolvedAnalyzeOptions,
  quran: QuranIndex
): AlignmentSegment[] {
  if (!options.inference.enabled) return segments;
  const output = segments.map((segment) => ({ ...segment })) as AlignmentSegment[];

  for (let index = 1; index < output.length - 1; index += 1) {
    const gap = output[index]!;
    const previous = output[index - 1]!;
    const next = output[index + 1]!;

    if (gap.type !== "unmatched" || gap.reason === "silence") continue;
    if (!isAyahLike(previous) || !isAyahLike(next)) continue;
    const gapDuration = gap.end - gap.start;
    if (
      previous.confidence < options.inference.minimumNeighborConfidence ||
      next.confidence < options.inference.minimumNeighborConfidence
    ) continue;

    const previousRef = lastRef(previous);
    const nextRef = firstRef(next);

    // X = verset 5, Y inconnu, Z = verset 5 : Y est une autre portion du même verset.
    if (
      options.inference.sameAyahBridgeEnabled &&
      gapDuration <= options.inference.sameAyahBridgeMaximumGapSeconds &&
      previousRef.surah === nextRef.surah &&
      previousRef.ayah === nextRef.ayah
    ) {
      const confidence = bridgeConfidence(previous, next);
      output[index] = {
        id: gap.id,
        type: "ayah",
        surah: previousRef.surah,
        ayah: previousRef.ayah,
        start: gap.start,
        end: gap.end,
        confidence,
        confidenceLevel: level(confidence, options),
        source: "inferred",
        boundaryStatus: "estimated",
        transitionReason: "same-ayah-bridge",
        inference: {
          reason: "same-ayah-bridge",
          previous: `${previousRef.surah}:${previousRef.ayah}`,
          next: `${nextRef.surah}:${nextRef.ayah}`
        }
      };
      continue;
    }

    if (previousRef.surah !== nextRef.surah) continue;

    // X = 164, Y inconnu, Z = 165 : Y peut contenir la fin de X et le début de Z.
    if (
      options.inference.boundaryBridgeEnabled &&
      gapDuration <= options.inference.maximumGapSeconds &&
      nextRef.ayah - previousRef.ayah === 1
    ) {
      const confidence = bridgeConfidence(previous, next) * 0.94;
      output[index] = {
        id: gap.id,
        type: "ayah-group",
        ayahs: [previousRef, nextRef],
        start: gap.start,
        end: gap.end,
        confidence,
        confidenceLevel: level(confidence, options),
        source: "inferred",
        boundaryStatus: "shared"
      };
      continue;
    }

    if (gapDuration > options.inference.maximumGapSeconds) continue;
    const missingCount = nextRef.ayah - previousRef.ayah - 1;
    if (missingCount < 1 || missingCount > options.inference.maxMissingAyahs) continue;

    const refs = quran.range(previousRef.surah, previousRef.ayah + 1, nextRef.ayah - 1);
    if (refs.length !== missingCount) continue;
    const confidence = clamp(
      Math.max(
        options.inference.minimumInferredConfidence,
        Math.min(previous.confidence, next.confidence) * 0.85
      )
    );

    if (refs.length === 1) {
      const ref = refs[0]!;
      output[index] = {
        id: gap.id,
        type: "ayah",
        surah: ref.surah,
        ayah: ref.ayah,
        start: gap.start,
        end: gap.end,
        confidence,
        confidenceLevel: level(confidence, options),
        source: "inferred",
        boundaryStatus: "estimated",
        transitionReason: "inferred",
        inference: {
          reason: "sequential-gap",
          previous: `${previousRef.surah}:${previousRef.ayah}`,
          next: `${nextRef.surah}:${nextRef.ayah}`
        }
      };
    } else {
      output[index] = {
        id: gap.id,
        type: "ayah-group",
        ayahs: refs,
        start: gap.start,
        end: gap.end,
        confidence,
        confidenceLevel: level(confidence, options),
        source: "inferred",
        boundaryStatus: "shared"
      };
    }
  }
  return output;
}

/** Fusionne les portions X / Y / Z du même verset après la passe de pont. */
export function mergeInferredBridges(segments: AlignmentSegment[]): AlignmentSegment[] {
  const output: AlignmentSegment[] = [];
  for (const segment of segments) {
    const previous = output.at(-1);
    if (
      previous?.type === "ayah" &&
      segment.type === "ayah" &&
      previous.surah === segment.surah &&
      previous.ayah === segment.ayah &&
      segment.start - previous.end <= 0.75 &&
      (previous.transitionReason === "same-ayah-bridge" ||
        segment.transitionReason === "same-ayah-bridge" ||
        previous.inference?.reason === "same-ayah-bridge" ||
        segment.inference?.reason === "same-ayah-bridge")
    ) {
      const oldEnd = previous.end;
      previous.end = segment.end;
      previous.confidence = Math.max(previous.confidence, segment.confidence);
      previous.confidenceLevel = previous.confidence >= 0.85 ? "high" : previous.confidence >= 0.65 ? "medium" : "low";
      previous.occurrences = [
        ...(previous.occurrences ?? [{ start: previous.start, end: oldEnd }]),
        { start: segment.start, end: segment.end }
      ];
      previous.repeatCount = Math.max(1, previous.repeatCount ?? 1);
      previous.transitionReason = "same-ayah-bridge";
      previous.resolutionReason = previous.resolutionReason ?? "Plusieurs portions séparées par une pause ont été réunies dans le même verset.";
      continue;
    }
    output.push({ ...segment });
  }
  return output;
}
