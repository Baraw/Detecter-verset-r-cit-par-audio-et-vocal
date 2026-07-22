import type {
  AdaptiveActivityOptions,
  AnalysisLimits,
  ConfidenceThresholds,
  InferenceOptions,
  PerformanceOptions,
  RescueOptions,
  SequenceOptions,
  AnalyzeOptions,
  ResolvedAnalyzeOptions
} from "./types.js";

export const SAMPLE_RATE = 16_000;
export const ENGINE_VERSION = "0.2.9";
export const SCHEMA_VERSION = "1.0.0" as const;

export const DEFAULT_LIMITS: AnalysisLimits = {
  maxDurationSeconds: 15 * 60,
  maxFileSizeBytes: 35 * 1024 * 1024
};

export const DEFAULT_CONFIDENCE_THRESHOLDS: ConfidenceThresholds = {
  high: 0.85,
  medium: 0.65,
  minimumAccepted: 0.5,
  automaticInference: 0.65,
  specialPhrase: 0.72,
  rescueMinimum: 0.42
};

export const DEFAULT_SEQUENCE_OPTIONS: SequenceOptions = {
  strategy: "continuous",
  strictSurahLock: true,
  requireBreakForSurahChange: true,
  episodeConsensusSegments: 8,
  minimumSurahConfirmations: 2,
  episodeMinimumSupport: 0.72,
  episodeConsensusMargin: 0.08,
  ambiguousCandidateMargin: 0.06,
  allowFatihaEpisodeBoundary: true,
  unresolvedWithinLockedSurah: true,
  topKCandidates: 8,
  continuityWeight: 1.2,
  sameAyahBonus: 0.24,
  nextAyahBonus: 0.34,
  smallForwardBonus: 0.10,
  previousAyahPenalty: 0.12,
  distantJumpPenalty: 0.78,
  surahChangePenalty: 1.05,
  confirmedSurahChangeBonus: 0.62,
  switchConfirmationWindows: 2,
  minimumSwitchMargin: 0.14,
  localSearchRadius: 4,
  globalSearchUnlockFailures: 3,
  maxSequentialGap: 5,
  longSilenceSeconds: 2.5,
  preserveRawPredictions: true,
  allowContextualCorrection: true
};

export const DEFAULT_INFERENCE_OPTIONS: InferenceOptions = {
  enabled: true,
  maxMissingAyahs: 2,
  minimumNeighborConfidence: 0.78,
  minimumInferredConfidence: 0.62,
  maximumGapSeconds: 22,
  sameAyahBridgeEnabled: true,
  sameAyahBridgeMaximumGapSeconds: 45,
  boundaryBridgeEnabled: true
};

export const DEFAULT_ADAPTIVE_ACTIVITY_OPTIONS: AdaptiveActivityOptions = {
  enabled: true,
  frameSeconds: 0.03,
  noisePercentile: 0.18,
  marginDb: 7.5,
  minimumRms: 0.00035,
  maximumRmsThreshold: 0.025,
  minimumSpeechSeconds: 0.18,
  minimumSilenceSeconds: 0.75,
  paddingSeconds: 0.45,
  mergeGapSeconds: 0.28,
  useSpectralChange: true
};

export const DEFAULT_RESCUE_OPTIONS: RescueOptions = {
  enabled: true,
  engineMode: "tilawa-segmented",
  multiScaleWindowSeconds: [7, 10, 16],
  maximumPasses: 2,
  maximumRegions: 40,
  maximumWindowsPerRegion: 5,
  minimumRegionSeconds: 0.8,
  maximumRegionSeconds: 45,
  contextPaddingSeconds: 2.5,
  localSearchFirst: true,
  globalSearchFallback: false,
  exposePartialPositions: true,
  specialPhraseDetection: true,
  recitationSegmenter: "heuristic",
  whisperFallback: "off",
  whisperBeamSize: 5,
  whisperWordTimestamps: true,
  whisperVadFilter: true,
  whisperVadMinimumSilenceMs: 500,
  whisperMaximumRegionSeconds: 12,
  whisperMaximumRegions: 8,
  whisperMaximumTotalSeconds: 90,
  forcedAlignment: "off"
};

export const DEFAULT_PERFORMANCE_OPTIONS: PerformanceOptions = {
  useAllCpuThreads: true,
  maxCpuThreads: undefined,
  warmupModel: true,
  reuseInferenceBuffers: true,
  enableProfiling: false
};

function normalizeScales(values: number[] | undefined): number[] {
  const source = values?.length ? values : DEFAULT_RESCUE_OPTIONS.multiScaleWindowSeconds;
  return [...new Set(source.filter((value) => Number.isFinite(value) && value >= 2 && value <= 60))]
    .sort((a, b) => a - b);
}

export function resolveAnalyzeOptions(options: AnalyzeOptions): ResolvedAnalyzeOptions {
  const adaptive = {
    ...DEFAULT_ADAPTIVE_ACTIVITY_OPTIONS,
    ...(options.adaptiveActivity ?? {})
  };
  // Compatibility with the previous three flat activity options.
  if (options.minimumSilenceSeconds != null) adaptive.minimumSilenceSeconds = options.minimumSilenceSeconds;
  if (options.activityPaddingSeconds != null) adaptive.paddingSeconds = options.activityPaddingSeconds;

  const rescue = {
    ...DEFAULT_RESCUE_OPTIONS,
    ...(options.rescue ?? {}),
    multiScaleWindowSeconds: normalizeScales(options.rescue?.multiScaleWindowSeconds)
  };

  return {
    searchMode: options.searchMode ?? "automatic",
    surah: options.surah,
    surahs: [...new Set(options.surahs ?? [])].sort((a, b) => a - b),
    ranges: (options.ranges ?? []).map((range) => ({ ...range })),
    expectedSurahCount: options.expectedSurahCount,
    precision: options.precision ?? "balanced",
    repetitionMode: options.repetitionMode ?? "merge",
    allowBacktracking: options.allowBacktracking ?? true,
    maxAyahsPerSharedInterval: Math.max(1, options.maxAyahsPerSharedInterval ?? 4),
    confidence: {
      ...DEFAULT_CONFIDENCE_THRESHOLDS,
      ...(options.confidence ?? {})
    },
    inference: {
      ...DEFAULT_INFERENCE_OPTIONS,
      ...(options.inference ?? {})
    },
    includeCandidates: options.includeCandidates ?? true,
    includeRawEvidence: options.includeRawEvidence ?? false,
    silenceRmsThreshold: options.silenceRmsThreshold ?? 0.004,
    trimSilence: options.trimSilence ?? true,
    minimumSilenceSeconds: options.minimumSilenceSeconds ?? adaptive.minimumSilenceSeconds,
    activityPaddingSeconds: options.activityPaddingSeconds ?? adaptive.paddingSeconds,
    adaptiveActivity: adaptive,
    rescue,
    performance: {
      ...DEFAULT_PERFORMANCE_OPTIONS,
      ...(options.performance ?? {})
    },
    sequence: {
      ...DEFAULT_SEQUENCE_OPTIONS,
      ...(options.sequence ?? {})
    }
  };
}
