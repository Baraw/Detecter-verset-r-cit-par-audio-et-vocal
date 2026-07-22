import type {
  AlignmentSegment,
  AyahReference,
  ResolvedAnalyzeOptions
} from "@quran-aligner/shared";
import type { AcceptedEvidence } from "./evidence.js";
import { predictionToEvidence } from "./evidence.js";
import type { PredictionHint, WindowPredictor } from "./contracts.js";
import { sliceSeconds } from "./audio-utils.js";
import { QuranIndex } from "./quran-index.js";

export interface RescueResult {
  evidence: AcceptedEvidence[];
  analyzedWindowCount: number;
  passCount: number;
  reanalyzedRegionCount: number;
  localSearchInferenceCount: number;
  globalSearchInferenceCount: number;
  whisperInferenceCount: number;
  whisperAudioSeconds: number;
  whisperElapsedMs: number;
  whisperRecoveredRegionCount: number;
  whisperRefinedRegionCount: number;
  whisperAmbiguousRegionCount: number;
  whisperRejectedRegionCount: number;
  whisperRuntime?: {
    device: "cpu" | "cuda" | "unknown";
    computeType: string;
    model: string;
  };
  optionalWarnings: string[];
}

function firstRef(segment: AlignmentSegment | undefined): AyahReference | undefined {
  if (segment?.type === "ayah") return { surah: segment.surah, ayah: segment.ayah };
  if (segment?.type === "ayah-group") return segment.ayahs[0];
  return undefined;
}

function lastRef(segment: AlignmentSegment | undefined): AyahReference | undefined {
  if (segment?.type === "ayah") return { surah: segment.surah, ayah: segment.ayah };
  if (segment?.type === "ayah-group") return segment.ayahs.at(-1);
  return undefined;
}

function findPreviousRef(segments: AlignmentSegment[], index: number): AyahReference | undefined {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const ref = lastRef(segments[cursor]);
    if (ref) return ref;
    if (segments[cursor]?.type === "special") break;
  }
  return undefined;
}

function findNextRef(segments: AlignmentSegment[], index: number): AyahReference | undefined {
  for (let cursor = index + 1; cursor < segments.length; cursor += 1) {
    const ref = firstRef(segments[cursor]);
    if (ref) return ref;
    if (segments[cursor]?.type === "special") break;
  }
  return undefined;
}

function localRefs(
  previous: AyahReference | undefined,
  next: AyahReference | undefined,
  quran: QuranIndex,
  radius: number
): AyahReference[] {
  const refs: AyahReference[] = [];
  const addRange = (surah: number, from: number, to: number) => {
    refs.push(...quran.range(surah, Math.max(1, from), Math.max(1, to)));
  };
  if (previous && next && previous.surah === next.surah) {
    addRange(previous.surah, Math.min(previous.ayah, next.ayah) - radius, Math.max(previous.ayah, next.ayah) + radius);
  } else {
    if (previous) addRange(previous.surah, previous.ayah - 1, previous.ayah + radius);
    if (next) addRange(next.surah, next.ayah - radius, next.ayah + 1);
  }
  const map = new Map(refs.map((ref) => [`${ref.surah}:${ref.ayah}`, ref]));
  return [...map.values()];
}

function lockedSurahForSegment(
  segment: AlignmentSegment,
  previous: AyahReference | undefined,
  next: AyahReference | undefined
): number | undefined {
  if (segment.lockedSurah) return segment.lockedSurah;
  if (segment.type === "unmatched" && segment.surahContext) return segment.surahContext;
  if (segment.type === "ayah") return segment.surah;
  if (segment.type === "ayah-group" && segment.ayahs.every((ref) => ref.surah === segment.ayahs[0]?.surah)) {
    return segment.ayahs[0]?.surah;
  }
  return previous?.surah === next?.surah ? previous?.surah : undefined;
}

function refsWithinLockedSurah(
  lockedSurah: number | undefined,
  previous: AyahReference | undefined,
  next: AyahReference | undefined,
  quran: QuranIndex,
  radius: number
): AyahReference[] {
  if (!lockedSurah) return localRefs(previous, next, quran, radius);
  const anchors = [previous, next]
    .filter((ref): ref is AyahReference => Boolean(ref && ref.surah === lockedSurah))
    .map((ref) => ref.ayah);
  const from = anchors.length ? Math.min(...anchors) - radius : 1;
  const to = anchors.length ? Math.max(...anchors) + radius : 1 + radius * 2;
  return quran.range(lockedSurah, Math.max(1, from), Math.max(1, to));
}

function candidateMargin(segment: AlignmentSegment): number | undefined {
  if (segment.type !== "ayah" && segment.type !== "ayah-group") return undefined;
  const scores = (segment.candidates ?? [])
    .map((candidate) => candidate.finalScore ?? candidate.confidence)
    .filter(Number.isFinite)
    .sort((a, b) => b - a);
  if (scores.length < 2) return undefined;
  return Math.max(0, (scores[0] ?? 0) - (scores[1] ?? 0));
}

function isAmbiguousRecognizedSegment(segment: AlignmentSegment, options: ResolvedAnalyzeOptions): boolean {
  if (segment.type !== "ayah" && segment.type !== "ayah-group") return false;
  if (segment.end - segment.start < options.rescue.minimumRegionSeconds) return false;
  const margin = candidateMargin(segment);
  const veryLowConfidence = segment.confidence < options.confidence.medium;
  const trulyAmbiguous = margin != null && margin <= options.sequence.ambiguousCandidateMargin / 2;
  const weakInference = segment.source === "inferred" && segment.confidence < options.confidence.high;
  return veryLowConfidence || trulyAmbiguous || weakInference;
}

function centeredWindow(
  start: number,
  end: number,
  scale: number,
  duration: number,
  padding: number
): { start: number; end: number } {
  const targetStart = Math.max(0, start - padding);
  const targetEnd = Math.min(duration, end + padding);
  const center = (targetStart + targetEnd) / 2;
  const windowSeconds = Math.max(scale, targetEnd - targetStart);
  let windowStart = Math.max(0, center - windowSeconds / 2);
  let windowEnd = Math.min(duration, windowStart + windowSeconds);
  windowStart = Math.max(0, windowEnd - windowSeconds);
  return { start: windowStart, end: windowEnd };
}

function windowsForGap(
  start: number,
  end: number,
  duration: number,
  options: ResolvedAnalyzeOptions
): Array<{ start: number; end: number; scale: number }> {
  const seen = new Set<string>();
  const output: Array<{ start: number; end: number; scale: number }> = [];
  const gapDuration = end - start;
  const ordered = options.rescue.multiScaleWindowSeconds
    .slice()
    .sort((a, b) => Math.abs(a - gapDuration) - Math.abs(b - gapDuration));
  for (const scale of ordered) {
    const window = centeredWindow(start, end, scale, duration, options.rescue.contextPaddingSeconds);
    const key = `${window.start.toFixed(3)}:${window.end.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    output.push({ ...window, scale });
    if (output.length >= options.rescue.maximumWindowsPerRegion) break;
  }
  return output;
}

export async function rescueUnmatchedRegions(params: {
  audio: Float32Array;
  sampleRate: number;
  duration: number;
  segments: AlignmentSegment[];
  options: ResolvedAnalyzeOptions;
  quran: QuranIndex;
  predictor: WindowPredictor;
  fallbackPredictor?: WindowPredictor;
  onProgress?: (message: string, completed: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<RescueResult> {
  const { options } = params;
  if (!options.rescue.enabled) return {
    evidence: [], analyzedWindowCount: 0, passCount: 0, reanalyzedRegionCount: 0,
    localSearchInferenceCount: 0, globalSearchInferenceCount: 0, whisperInferenceCount: 0,
    whisperAudioSeconds: 0, whisperElapsedMs: 0, whisperRecoveredRegionCount: 0,
    whisperRefinedRegionCount: 0, whisperAmbiguousRegionCount: 0,
    whisperRejectedRegionCount: 0, optionalWarnings: []
  };

  const gaps = params.segments
    .map((segment, index) => ({ segment, index }))
    .filter(({ segment }) =>
      segment.type === "unmatched" &&
      segment.reason !== "silence" &&
      segment.end - segment.start >= options.rescue.minimumRegionSeconds
    )
    .slice(0, options.rescue.maximumRegions);

  const total = gaps.reduce(
    (sum, { segment }) => sum + windowsForGap(segment.start, segment.end, params.duration, options).length,
    0
  );
  const evidence: AcceptedEvidence[] = [];
  let completed = 0;
  let passCount = 0;
  let localSearchInferenceCount = 0;
  let globalSearchInferenceCount = 0;
  let whisperInferenceCount = 0;
  let whisperAudioSeconds = 0;
  let whisperElapsedMs = 0;
  let whisperRecoveredRegionCount = 0;
  let whisperRefinedRegionCount = 0;
  let whisperAmbiguousRegionCount = 0;
  let whisperRejectedRegionCount = 0;
  let whisperRuntime: RescueResult["whisperRuntime"];
  const optionalWarnings: string[] = [];
  let whisperRegionBudget = Math.max(0, options.rescue.whisperMaximumRegions);
  let whisperSecondsBudget = Math.max(0, options.rescue.whisperMaximumTotalSeconds);

  for (const { segment, index } of gaps) {
    if (params.signal?.aborted) break;
    const previous = findPreviousRef(params.segments, index);
    const next = findNextRef(params.segments, index);
    const lockedSurah = lockedSurahForSegment(segment, previous, next);
    const allowedRefs = refsWithinLockedSurah(
      lockedSurah,
      previous,
      next,
      params.quran,
      options.sequence.localSearchRadius
    );
    const windows = windowsForGap(segment.start, segment.end, params.duration, options);
    let regionAccepted = false;

    for (const window of windows) {
      if (params.signal?.aborted) break;
      const hint: PredictionHint = {
        previous,
        next,
        allowedRefs,
        localOnly: options.rescue.localSearchFirst && allowedRefs.length > 0,
        topK: options.sequence.topKCandidates,
        pass: "rescue",
        scaleSeconds: window.scale
      };
      const prediction = await params.predictor.predict(
        sliceSeconds(params.audio, params.sampleRate, window.start, window.end),
        hint
      );
      if (hint.localOnly) localSearchInferenceCount += 1;
      else globalSearchInferenceCount += 1;
      const item = predictionToEvidence(prediction, window.start, window.end, options, params.quran, {
        pass: "rescue",
        scaleSeconds: window.scale
      });
      evidence.push(item);
      regionAccepted ||= item.accepted;
      completed += 1;
      params.onProgress?.(
        `Secours ${completed}/${Math.max(1, total)} — ${window.start.toFixed(2)}–${window.end.toFixed(2)} s, échelle ${window.scale}s → ${prediction.specialLabel ?? `${prediction.surah}:${prediction.ayah}`}, score ${prediction.score.toFixed(3)}${item.accepted ? "" : " — rejeté"}.`,
        completed,
        total
      );
    }
    passCount = Math.max(passCount, 1);

    if (!regionAccepted && options.rescue.globalSearchFallback && allowedRefs.length > 0) {
      const globalWindow = centeredWindow(
        segment.start,
        segment.end,
        Math.min(24, Math.max(7, segment.end - segment.start + options.rescue.contextPaddingSeconds * 2)),
        params.duration,
        options.rescue.contextPaddingSeconds
      );
      const prediction = await params.predictor.predict(
        sliceSeconds(params.audio, params.sampleRate, globalWindow.start, globalWindow.end),
        { previous, next, allowedRefs, localOnly: false, topK: options.sequence.topKCandidates, pass: "rescue", scaleSeconds: globalWindow.end - globalWindow.start }
      );
      const item = predictionToEvidence(prediction, globalWindow.start, globalWindow.end, options, params.quran, {
        pass: "rescue",
        scaleSeconds: globalWindow.end - globalWindow.start
      });
      evidence.push(item);
      regionAccepted ||= item.accepted;
      completed += 1;
      globalSearchInferenceCount += 1;
      passCount = Math.max(passCount, 2);
      params.onProgress?.(
        `Secours global — ${globalWindow.start.toFixed(2)}–${globalWindow.end.toFixed(2)} s → ${prediction.specialLabel ?? `${prediction.surah}:${prediction.ayah}`}, score ${prediction.score.toFixed(3)}${item.accepted ? "" : " — rejeté"}.`,
        completed,
        Math.max(total, completed)
      );
    }

    if (
      !regionAccepted &&
      options.rescue.whisperFallback !== "off" &&
      params.fallbackPredictor &&
      lockedSurah != null &&
      allowedRefs.length > 0 &&
      whisperRegionBudget > 0 &&
      whisperSecondsBudget >= options.rescue.minimumRegionSeconds
    ) {
      const requestedSeconds = Math.min(
        options.rescue.whisperMaximumRegionSeconds,
        whisperSecondsBudget,
        segment.end - segment.start + 4
      );
      const window = centeredWindow(
        segment.start,
        segment.end,
        requestedSeconds,
        params.duration,
        2
      );
      const prediction = await params.fallbackPredictor.predict(
        sliceSeconds(params.audio, params.sampleRate, window.start, window.end),
        { previous, next, allowedRefs, localOnly: true, topK: options.sequence.topKCandidates, pass: "rescue" }
      );
      const whisperEvidence = predictionToEvidence(prediction, window.start, window.end, options, params.quran, { pass: "rescue" });
      evidence.push(whisperEvidence);
      completed += 1;
      whisperInferenceCount += 1;
      whisperRegionBudget -= 1;
      whisperSecondsBudget = Math.max(0, whisperSecondsBudget - (window.end - window.start));
      whisperAudioSeconds += window.end - window.start;
      whisperElapsedMs += prediction.transcriptionElapsedMs ?? 0;
      whisperRuntime = prediction.whisperRuntime ?? whisperRuntime;
      if (whisperEvidence.accepted) whisperRecoveredRegionCount += 1;
      else whisperRejectedRegionCount += 1;
      passCount = Math.max(passCount, 3);
    } else if (!regionAccepted && options.rescue.whisperFallback !== "off" && !params.fallbackPredictor) {
      optionalWarnings.push("Whisper Quran n’est pas installé : la passe de secours correspondante a été ignorée.");
    }
  }

  if (options.rescue.whisperFallback !== "off" && params.fallbackPredictor) {
    const remainingCapacity = Math.max(0, Math.min(
      options.rescue.maximumRegions - gaps.length,
      whisperRegionBudget
    ));
    const ambiguous = params.segments
      .map((segment, index) => ({ segment, index }))
      .filter(({ segment }) => isAmbiguousRecognizedSegment(segment, options))
      .slice(0, remainingCapacity);
    whisperAmbiguousRegionCount = ambiguous.length;

    for (const { segment, index } of ambiguous) {
      if (params.signal?.aborted || whisperRegionBudget <= 0 || whisperSecondsBudget < options.rescue.minimumRegionSeconds) break;
      const previous = findPreviousRef(params.segments, index);
      const next = findNextRef(params.segments, index);
      const lockedSurah = lockedSurahForSegment(segment, previous, next);
      if (!lockedSurah) continue;
      const allowedRefs = refsWithinLockedSurah(
        lockedSurah,
        previous,
        next,
        params.quran,
        options.sequence.localSearchRadius
      );
      if (!allowedRefs.length) continue;
      const requestedSeconds = Math.min(
        options.rescue.whisperMaximumRegionSeconds,
        whisperSecondsBudget,
        segment.end - segment.start + 2
      );
      const window = centeredWindow(
        segment.start,
        segment.end,
        requestedSeconds,
        params.duration,
        1
      );
      const prediction = await params.fallbackPredictor.predict(
        sliceSeconds(params.audio, params.sampleRate, window.start, window.end),
        {
          previous,
          next,
          allowedRefs,
          localOnly: true,
          topK: options.sequence.topKCandidates,
          pass: "rescue",
          scaleSeconds: window.end - window.start
        }
      );
      const item = predictionToEvidence(prediction, window.start, window.end, options, params.quran, {
        pass: "rescue",
        scaleSeconds: window.end - window.start
      });
      evidence.push(item);
      completed += 1;
      whisperInferenceCount += 1;
      whisperRegionBudget -= 1;
      whisperSecondsBudget = Math.max(0, whisperSecondsBudget - (window.end - window.start));
      whisperAudioSeconds += window.end - window.start;
      whisperElapsedMs += prediction.transcriptionElapsedMs ?? 0;
      whisperRuntime = prediction.whisperRuntime ?? whisperRuntime;
      if (item.accepted) whisperRefinedRegionCount += 1;
      else whisperRejectedRegionCount += 1;
      passCount = Math.max(passCount, 3);
      params.onProgress?.(
        `Whisper ciblé — épisode ${segment.episodeId ?? "?"}, sourate ${lockedSurah}, ${window.start.toFixed(2)}–${window.end.toFixed(2)} s → ${prediction.surah}:${prediction.ayah}, score ${prediction.score.toFixed(3)}${item.accepted ? "" : " — rejeté"}.`,
        completed,
        Math.max(total, completed)
      );
    }
  }

  return {
    evidence,
    analyzedWindowCount: completed,
    passCount,
    reanalyzedRegionCount: gaps.length + whisperAmbiguousRegionCount,
    localSearchInferenceCount,
    globalSearchInferenceCount,
    whisperInferenceCount,
    whisperAudioSeconds,
    whisperElapsedMs,
    whisperRecoveredRegionCount,
    whisperRefinedRegionCount,
    whisperAmbiguousRegionCount,
    whisperRejectedRegionCount,
    whisperRuntime,
    optionalWarnings: [...new Set(optionalWarnings)]
  };
}
