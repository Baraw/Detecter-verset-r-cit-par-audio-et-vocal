import {
  ENGINE_VERSION,
  SAMPLE_RATE,
  SCHEMA_VERSION,
  QuranAlignerError,
  resolveAnalyzeOptions,
  validateAnalyzeOptions,
  type AlignmentResult,
  type AnalyzeOptions,
  type AudioMetadata,
  type QuranVerseRecord
} from "@quran-aligner/shared";
import type { AnalyzePcmContext } from "./contracts.js";
import { detectAdaptiveActivityRegions } from "./activity.js";
import { rms, sliceSeconds } from "./audio-utils.js";
import { predictionToEvidence, type AcceptedEvidence } from "./evidence.js";
import { inferSequentialGaps, mergeInferredBridges } from "./inference.js";
import { refineWithForcedAlignment } from "./forced-alignment.js";
import { rescueUnmatchedRegions } from "./rescue.js";
import { resolveSequenceDetailed } from "./sequence-resolver.js";
import { QuranIndex } from "./quran-index.js";
import { createWarnings, summarize } from "./summary.js";
import { constructTimeline } from "./timeline.js";
import { createWindows, createWindowsForRegions, profileForPrecision } from "./windowing.js";

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new QuranAlignerError("ANALYSIS_CANCELLED", "Analyse annulée.", { recoverable: true });
  }
}

function confidenceReference(surah: number, ayah: number, ayahEnd: number | null): string {
  if (!surah || !ayah) return "0:0";
  return ayahEnd && ayahEnd !== ayah ? `${surah}:${ayah}-${ayahEnd}` : `${surah}:${ayah}`;
}

function currentHeapBytes(): number | undefined {
  const candidate = performance as { memory?: { usedJSHeapSize?: number } };
  const value = candidate.memory?.usedJSHeapSize;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export async function analyzePcm(
  audio: Float32Array,
  audioMetadata: Omit<AudioMetadata, "duration" | "processingSampleRate" | "channels">,
  optionsInput: AnalyzeOptions,
  quranRecords: QuranVerseRecord[],
  context: AnalyzePcmContext
): Promise<AlignmentResult> {
  validateAnalyzeOptions(optionsInput);
  const options = resolveAnalyzeOptions(optionsInput);
  const quran = new QuranIndex(quranRecords);
  const duration = audio.length / SAMPLE_RATE;
  const profile = profileForPrecision(options.precision);
  const evidence: AcceptedEvidence[] = [];
  let silentWindowCount = 0;
  const startedAt = performance.now();
  const moduleTimingsMs = {
    activityMs: 0,
    primaryInferenceMs: 0,
    timelineMs: 0,
    rescueMs: 0,
    whisperMs: 0,
    sequenceMs: 0,
    forcedAlignmentMs: 0,
    finalizationMs: 0
  };
  let estimatedPeakMemoryBytes = currentHeapBytes();
  const sampleMemory = () => {
    const value = currentHeapBytes();
    if (value != null) estimatedPeakMemoryBytes = Math.max(estimatedPeakMemoryBytes ?? 0, value);
  };

  context.onProgress?.({
    phase: "detecting-activity",
    percent: 1,
    totalSeconds: duration,
    message: `Estimation adaptative du bruit et de l’activité vocale sur ${duration.toFixed(1)} s.`
  });

  const activityStartedAt = performance.now();
  const activity = detectAdaptiveActivityRegions(audio, SAMPLE_RATE, {
    ...options.adaptiveActivity,
    enabled: options.trimSilence && options.adaptiveActivity.enabled
  });
  moduleTimingsMs.activityMs = performance.now() - activityStartedAt;
  sampleMemory();
  const regions = options.trimSilence
    ? activity.regions
    : [{ start: 0, end: duration }];
  const windows = options.trimSilence
    ? createWindowsForRegions(regions, profile)
    : createWindows(duration, profile);
  const effectiveSilenceThreshold = options.adaptiveActivity.enabled
    ? Math.max(options.adaptiveActivity.minimumRms, activity.speechThresholdRms * 0.7)
    : options.silenceRmsThreshold;

  context.onProgress?.({
    phase: "detecting-activity",
    percent: 4,
    totalSeconds: duration,
    message: options.trimSilence
      ? `${regions.length} région(s) active(s), ${activity.skippedDuration.toFixed(1)} s masquées, bruit ${activity.noiseFloorRms.toFixed(5)} RMS, seuil parole ${activity.speechThresholdRms.toFixed(5)}, ${windows.length} fenêtre(s) principales.`
      : `${windows.length} fenêtre(s), suppression des silences désactivée.`
  });

  for (let index = 0; index < windows.length; index += 1) {
    throwIfAborted(context.signal);
    const window = windows[index]!;
    const chunk = sliceSeconds(audio, SAMPLE_RATE, window.start, window.end);
    const activityRms = rms(chunk);
    let detail: string;

    if (options.trimSilence && activityRms < effectiveSilenceThreshold * 0.72) {
      silentWindowCount += 1;
      detail = `Fenêtre principale ${index + 1}/${windows.length} ignorée : bruit/silence (${window.start.toFixed(2)}–${window.end.toFixed(2)} s, RMS ${activityRms.toFixed(5)}).`;
    } else {
      const inferenceStartedAt = performance.now();
      const prediction = await context.predictor.predict(chunk, {
        topK: options.sequence.topKCandidates,
        pass: "primary",
        scaleSeconds: window.end - window.start
      });
      moduleTimingsMs.primaryInferenceMs += performance.now() - inferenceStartedAt;
      sampleMemory();
      const accepted = predictionToEvidence(prediction, window.start, window.end, options, quran, {
        pass: "primary",
        scaleSeconds: window.end - window.start
      });
      evidence.push(accepted);
      const reference = prediction.specialLabel ?? confidenceReference(prediction.surah, prediction.ayah, prediction.ayahEnd);
      detail = `Fenêtre principale ${index + 1}/${windows.length} (${window.start.toFixed(2)}–${window.end.toFixed(2)} s) → ${reference}, confiance calibrée ${prediction.score.toFixed(3)}, ${prediction.tokenCount ?? 0} token(s)${accepted.accepted ? "" : ` — rejetée (${accepted.rejectionReason ?? "inconnue"})`}.`;
    }

    context.onProgress?.({
      phase: "recognition",
      percent: 5 + Math.round(((index + 1) / Math.max(1, windows.length)) * 58),
      processedSeconds: window.end,
      totalSeconds: duration,
      message: detail
    });
  }

  throwIfAborted(context.signal);
  const acceptedPrimary = evidence.filter((item) => item.accepted).length;
  context.onProgress?.({
    phase: "boundary-refinement",
    percent: 65,
    processedSeconds: duration,
    totalSeconds: duration,
    message: `Première chronologie à partir de ${acceptedPrimary} preuve(s) acceptée(s) sur ${evidence.length} sortie(s) du modèle.`
  });

  const initialTimelineStartedAt = performance.now();
  let segments = constructTimeline({
    audio,
    sampleRate: SAMPLE_RATE,
    duration,
    binSeconds: profile.binSeconds,
    evidence,
    options,
    quran,
    silenceThresholdRms: effectiveSilenceThreshold
  });
  moduleTimingsMs.timelineMs += performance.now() - initialTimelineStartedAt;
  const coverageBeforeRescueRatio = summarize(segments).recognizedDuration / Math.max(0.001, duration);
  sampleMemory();

  let rescueWindowCount = 0;
  let rescuePassCount = 0;
  let reanalyzedRegionCount = 0;
  let localSearchInferenceCount = 0;
  let globalSearchInferenceCount = 0;
  let whisperInferenceCount = 0;
  let whisperAudioSeconds = 0;
  let whisperRecoveredRegionCount = 0;
  let whisperRefinedRegionCount = 0;
  let whisperAmbiguousRegionCount = 0;
  let whisperRejectedRegionCount = 0;
  let whisperRuntime: AlignmentResult["processing"]["whisperRuntime"];
  const optionalWarnings: string[] = [];
  if (options.rescue.enabled) {
    const rescueStartedAt = performance.now();
    const rescue = await rescueUnmatchedRegions({
      audio,
      sampleRate: SAMPLE_RATE,
      duration,
      segments,
      options,
      quran,
      predictor: context.predictor,
      fallbackPredictor: context.fallbackPredictor,
      signal: context.signal,
      onProgress: (message, completed, total) => context.onProgress?.({
        phase: "rescue-analysis",
        percent: 66 + Math.round((completed / Math.max(1, total)) * 16),
        processedSeconds: duration,
        totalSeconds: duration,
        message
      })
    });
    moduleTimingsMs.rescueMs = performance.now() - rescueStartedAt;
    rescueWindowCount = rescue.analyzedWindowCount;
    rescuePassCount = rescue.passCount;
    reanalyzedRegionCount = rescue.reanalyzedRegionCount;
    localSearchInferenceCount = rescue.localSearchInferenceCount;
    globalSearchInferenceCount = rescue.globalSearchInferenceCount;
    whisperInferenceCount = rescue.whisperInferenceCount;
    whisperAudioSeconds = rescue.whisperAudioSeconds;
    whisperRecoveredRegionCount = rescue.whisperRecoveredRegionCount;
    whisperRefinedRegionCount = rescue.whisperRefinedRegionCount;
    whisperAmbiguousRegionCount = rescue.whisperAmbiguousRegionCount;
    whisperRejectedRegionCount = rescue.whisperRejectedRegionCount;
    whisperRuntime = rescue.whisperRuntime;
    moduleTimingsMs.whisperMs = rescue.whisperElapsedMs;
    optionalWarnings.push(...rescue.optionalWarnings);
    sampleMemory();
    if (rescue.evidence.length) {
      evidence.push(...rescue.evidence);
      const rescueTimelineStartedAt = performance.now();
      segments = constructTimeline({
        audio,
        sampleRate: SAMPLE_RATE,
        duration,
        binSeconds: Math.min(profile.binSeconds, 0.5),
        evidence,
        options,
        quran,
        silenceThresholdRms: effectiveSilenceThreshold
      });
      moduleTimingsMs.timelineMs += performance.now() - rescueTimelineStartedAt;
    }
  }

  const coverageAfterRescueRatio = summarize(segments).recognizedDuration / Math.max(0.001, duration);

  context.onProgress?.({
    phase: "sequence-inference",
    percent: 84,
    processedSeconds: duration,
    totalSeconds: duration,
    message: `Résolution séquentielle, ponts de portions et continuité sur ${segments.length} segment(s).`
  });
  const sequenceStartedAt = performance.now();
  const sequenceResolution = resolveSequenceDetailed(segments, options, quran);
  segments = sequenceResolution.segments;
  segments = inferSequentialGaps(segments, options, quran);
  segments = mergeInferredBridges(segments);
  moduleTimingsMs.sequenceMs = performance.now() - sequenceStartedAt;
  sampleMemory();

  let forcedAlignmentCount = 0;
  let forcedAlignmentAttemptCount = 0;
  if (options.rescue.forcedAlignment !== "off") {
    const forcedStartedAt = performance.now();
    const forced = await refineWithForcedAlignment({
      audio,
      sampleRate: SAMPLE_RATE,
      segments,
      options,
      predictor: context.predictor,
      signal: context.signal,
      onProgress: (message, completed, total) => context.onProgress?.({
        phase: "forced-alignment",
        percent: 88 + Math.round((completed / Math.max(1, total)) * 8),
        processedSeconds: duration,
        totalSeconds: duration,
        message
      })
    });
    segments = forced.segments;
    forcedAlignmentCount = forced.alignedCount;
    forcedAlignmentAttemptCount = forced.attemptCount;
    moduleTimingsMs.forcedAlignmentMs = performance.now() - forcedStartedAt;
    sampleMemory();
  }

  const finalizationStartedAt = performance.now();
  const summary = summarize(segments);
  const warnings = createWarnings(segments);
  for (const message of optionalWarnings) {
    warnings.push({ code: "OPTIONAL_ENGINE_UNAVAILABLE", message });
  }
  if (options.rescue.recitationSegmenter === "external" && !context.optionalEngines?.recitationSegmenterAvailable) {
    warnings.push({
      code: "OPTIONAL_ENGINE_UNAVAILABLE",
      message: "Le segmentateur coranique externe n’est pas installé ; le segmentateur heuristique adaptatif a été utilisé."
    });
  }
  moduleTimingsMs.finalizationMs = performance.now() - finalizationStartedAt;
  sampleMemory();
  const elapsedMs = Math.round(performance.now() - startedAt);

  context.onProgress?.({
    phase: "completed",
    percent: 100,
    processedSeconds: duration,
    totalSeconds: duration,
    message: `Analyse terminée en ${(elapsedMs / 1000).toFixed(1)} s : ${summary.detectedAyahCount} détecté(s), ${summary.rescuedAyahCount ?? 0} secouru(s), ${summary.inferredAyahCount} déduit(s), ${summary.specialSegmentCount ?? 0} formule(s) spéciale(s).`
  });

  return {
    schemaVersion: SCHEMA_VERSION,
    engineVersion: ENGINE_VERSION,
    modelVersion: context.modelVersion,
    audio: {
      ...audioMetadata,
      duration,
      processingSampleRate: SAMPLE_RATE,
      channels: 1
    },
    options,
    segments,
    summary,
    warnings,
    processing: {
      backend: context.backend,
      elapsedMs,
      windowSeconds: profile.windowSeconds,
      hopSeconds: profile.hopSeconds,
      analyzedWindowCount: windows.length - silentWindowCount,
      primaryWindowCount: windows.length - silentWindowCount,
      skippedSilentWindowCount: silentWindowCount,
      detectedActivityRegionCount: regions.length,
      skippedSilenceSeconds: options.trimSilence ? activity.skippedDuration : 0,
      adaptiveNoiseFloorRms: activity.noiseFloorRms,
      adaptiveSpeechThresholdRms: activity.speechThresholdRms,
      rescuePassCount,
      rescueWindowCount,
      reanalyzedRegionCount,
      localSearchInferenceCount,
      globalSearchInferenceCount: (windows.length - silentWindowCount) + globalSearchInferenceCount,
      whisperInferenceCount,
      whisperAudioSeconds,
      whisperRecoveredRegionCount,
      whisperRefinedRegionCount,
      whisperAmbiguousRegionCount,
      whisperRejectedRegionCount,
      whisperRuntime,
      onnxInferenceCount: (windows.length - silentWindowCount) + rescueWindowCount + forcedAlignmentAttemptCount,
      forcedAlignmentAttemptCount,
      forcedAlignmentCount,
      specialPhraseCount: segments.filter((segment) => segment.type === "special").length,
      episodeCount: sequenceResolution.diagnostics.episodeCount,
      surahLockCount: sequenceResolution.diagnostics.surahLockCount,
      blockedSurahChangeCount: sequenceResolution.diagnostics.blockedSurahChangeCount,
      lockedSurahUnresolvedCount: sequenceResolution.diagnostics.unresolvedCount,
      coverageBeforeRescueRatio,
      coverageAfterRescueRatio,
      estimatedPeakMemoryBytes,
      moduleTimingsMs
    },
    rawEvidence: options.includeRawEvidence
      ? evidence.map(({ refs: _refs, signature: _signature, kind: _kind, ...item }) => item)
      : undefined
  };
}
