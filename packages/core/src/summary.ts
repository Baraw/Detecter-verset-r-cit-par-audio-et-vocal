import type {
  AlignmentSegment,
  AlignmentSummary,
  AlignmentWarning
} from "@quran-aligner/shared";

export function summarize(segments: AlignmentSegment[]): AlignmentSummary {
  let detectedAyahCount = 0;
  let inferredAyahCount = 0;
  let rescuedAyahCount = 0;
  let forcedAlignedAyahCount = 0;
  let specialSegmentCount = 0;
  let groupCount = 0;
  let unmatchedDuration = 0;
  let recognizedDuration = 0;
  const confidences: number[] = [];
  const surahs = new Set<number>();

  const countSource = (source: string | undefined, amount: number) => {
    if (source === "inferred") inferredAyahCount += amount;
    else if (source === "rescued") rescuedAyahCount += amount;
    else if (source === "forced-aligned") forcedAlignedAyahCount += amount;
    else detectedAyahCount += amount;
  };

  for (const segment of segments) {
    const duration = segment.end - segment.start;
    if (segment.type === "unmatched") {
      unmatchedDuration += duration;
      continue;
    }
    if (segment.type === "special") {
      specialSegmentCount += 1;
      continue;
    }

    recognizedDuration += duration;
    if (segment.confidence != null) confidences.push(segment.confidence);

    if (segment.type === "ayah") {
      surahs.add(segment.surah);
      countSource(segment.source, 1);
    } else {
      groupCount += 1;
      for (const ref of segment.ayahs) surahs.add(ref.surah);
      countSource(segment.source, segment.ayahs.length);
    }
  }

  return {
    detectedAyahCount,
    inferredAyahCount,
    rescuedAyahCount,
    forcedAlignedAyahCount,
    specialSegmentCount,
    groupCount,
    unmatchedDuration,
    recognizedDuration,
    averageConfidence: confidences.length
      ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length
      : 0,
    detectedSurahs: [...surahs].sort((a, b) => a - b)
  };
}

export function createWarnings(segments: AlignmentSegment[]): AlignmentWarning[] {
  const warnings: AlignmentWarning[] = [];
  const lowConfidence = segments
    .filter((segment) => "confidenceLevel" in segment && segment.confidenceLevel === "low")
    .map((segment) => segment.id);
  const inferred = segments.filter((segment) => segment.source === "inferred").map((segment) => segment.id);
  const unmatched = segments.filter((segment) => segment.type === "unmatched").map((segment) => segment.id);
  const lockedUnresolved = segments
    .filter((segment) => segment.type === "unmatched" && segment.reason === "continuous-surah-unresolved")
    .map((segment) => segment.id);

  if (lowConfidence.length) {
    warnings.push({ code: "LOW_CONFIDENCE", message: "Certains segments ont une confiance faible.", segmentIds: lowConfidence });
  }
  if (inferred.length) {
    warnings.push({
      code: "INFERRED_SEGMENTS_PRESENT",
      message: "Certains versets ont été proposés par continuité et non détectés directement.",
      segmentIds: inferred
    });
  }
  if (lockedUnresolved.length) {
    warnings.push({
      code: "SURAH_LOCK_UNRESOLVED",
      message: "Certaines portions ont été laissées non résolues afin de préserver la continuité de la sourate verrouillée.",
      segmentIds: lockedUnresolved
    });
  }
  if (unmatched.length) {
    warnings.push({
      code: "UNMATCHED_AUDIO_PRESENT",
      message: "Certaines portions n'ont pas été associées à un verset.",
      segmentIds: unmatched
    });
  }
  if (segments.some((segment) => segment.type === "ayah" && segment.boundaryStatus === "estimated")) {
    warnings.push({ code: "BOUNDARIES_ESTIMATED", message: "Certaines frontières restent des estimations temporelles." });
  }
  return warnings;
}
