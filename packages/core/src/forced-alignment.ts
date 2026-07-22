import {
  roundTime,
  type AlignmentSegment,
  type AyahReference,
  type AyahSegment,
  type ResolvedAnalyzeOptions
} from "@quran-aligner/shared";
import type { WindowPredictor } from "./contracts.js";
import { sliceSeconds } from "./audio-utils.js";

function refsFor(segment: AlignmentSegment): AyahReference[] {
  if (segment.type === "ayah") return [{ surah: segment.surah, ayah: segment.ayah }];
  if (segment.type === "ayah-group") return segment.ayahs;
  return [];
}

export async function refineWithForcedAlignment(params: {
  audio: Float32Array;
  sampleRate: number;
  segments: AlignmentSegment[];
  options: ResolvedAnalyzeOptions;
  predictor: WindowPredictor;
  onProgress?: (message: string, completed: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<{ segments: AlignmentSegment[]; alignedCount: number; attemptCount: number }> {
  const mode = params.options.rescue.forcedAlignment;
  if (mode === "off" || !params.predictor.align) return { segments: params.segments, alignedCount: 0, attemptCount: 0 };
  const eligible = params.segments
    .map((segment, index) => ({ segment, index }))
    .filter(({ segment }) => {
      if (segment.type === "ayah-group") return true;
      return mode === "all" && segment.type === "ayah" && segment.end - segment.start <= 45;
    });
  if (!eligible.length) return { segments: params.segments, alignedCount: 0, attemptCount: 0 };

  const output = params.segments.map((segment) => ({ ...segment })) as AlignmentSegment[];
  let alignedCount = 0;
  for (let order = 0; order < eligible.length; order += 1) {
    if (params.signal?.aborted) break;
    const { segment } = eligible[order]!;
    const refs = refsFor(segment);
    const clip = sliceSeconds(params.audio, params.sampleRate, segment.start, segment.end);
    const boundaries = await params.predictor.align(clip, refs);
    params.onProgress?.(
      `Alignement forcé ${order + 1}/${eligible.length} — ${refs.map((ref) => `${ref.surah}:${ref.ayah}`).join("-")}.`,
      order + 1,
      eligible.length
    );
    if (!boundaries.length) continue;

    if (segment.type === "ayah-group" && boundaries.length === refs.length) {
      const duration = segment.end - segment.start;
      const replacements: AyahSegment[] = boundaries.map((boundary, boundaryIndex) => {
        const start = roundTime(segment.start + duration * boundary.startRatio);
        const end = roundTime(segment.start + duration * boundary.endRatio);
        return {
          id: `${segment.id}_${boundaryIndex + 1}`,
          type: "ayah",
          surah: boundary.ref.surah,
          ayah: boundary.ref.ayah,
          start,
          end: Math.max(start + 0.001, end),
          confidence: Math.min(0.97, Math.max(segment.confidence, boundary.confidence)),
          confidenceLevel: boundary.confidence >= params.options.confidence.high ? "high" : "medium",
          source: "forced-aligned",
          boundaryStatus: "exact",
          position: { startRatio: 0, endRatio: 1 }
        };
      });
      const currentIndex = output.findIndex((item) => item.id === segment.id);
      if (currentIndex >= 0) {
        output.splice(currentIndex, 1, ...replacements);
        alignedCount += replacements.length;
      }
    } else if (segment.type === "ayah" && boundaries[0]) {
      const boundary = boundaries[0];
      const duration = segment.end - segment.start;
      const refinedStart = roundTime(segment.start + duration * Math.max(0, boundary.startRatio - 0.02));
      const refinedEnd = roundTime(segment.start + duration * Math.min(1, boundary.endRatio + 0.02));
      const currentIndex = output.findIndex((item) => item.id === segment.id);
      if (currentIndex >= 0) {
        const refined: AyahSegment = {
          ...segment,
          start: refinedStart,
          end: Math.max(refinedStart + 0.001, refinedEnd),
          boundaryStatus: "exact",
          source: segment.source === "inferred" ? "inferred" : "forced-aligned"
        };
        output[currentIndex] = refined;
        alignedCount += 1;
      }
    }
  }

  return {
    segments: output
      .filter((segment) => segment.end > segment.start)
      .sort((a, b) => a.start - b.start)
      .map((segment, index) => ({ ...segment, id: `seg_${String(index + 1).padStart(4, "0")}` })),
    alignedCount,
    attemptCount: eligible.length
  };
}
