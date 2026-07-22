import type {
  AlignmentResult,
  AlignmentSegment,
  AnalyzeOptions,
  AyahReference,
  ProcessingModuleTimings,
  ResolvedAnalyzeOptions
} from "@quran-aligner/browser";

export interface ProcedureLogEntry {
  timestamp: string;
  phase: string;
  message: string;
  percent?: number;
}

export type BenchmarkCategory = "usage-profile" | "module-ablation";
export type BenchmarkModuleId =
  | "adaptive-vad"
  | "strict-surah-lock"
  | "multi-scale-rescue"
  | "salah-state-machine"
  | "forced-alignment"
  | "global-rescue-search"
  | "external-recitation-segmenter"
  | "whisper-quran";

export interface BenchmarkSelection {
  includeUsageProfiles: boolean;
  includeModuleAblation: boolean;
  modules: BenchmarkModuleId[];
}

export interface BenchmarkProfile {
  id: string;
  label: string;
  description: string;
  expectedCost: "faible" | "moyen" | "élevé" | "très élevé";
  category: BenchmarkCategory;
  options: AnalyzeOptions;
  moduleId?: BenchmarkModuleId | "baseline";
  comparisonBaseProfileId?: string;
  /** Réutilise un résultat déjà calculé dans la même session. */
  reuseFromProfileId?: string;
}

export interface BenchmarkMetrics {
  heuristicScore: number;
  qualityScore: number;
  speedScore: number;
  coverageRatio: number;
  directDetectionRatio: number;
  inferredRatio: number;
  continuityRatio: number;
  suspiciousJumpCount: number;
  surahChangeCount: number;
  confirmedSurahChangeCount: number;
  unconfirmedSurahChangeCount: number;
  largeForwardJumpCount: number;
  backtrackCount: number;
  repeatCount: number;
  unresolvedSegmentCount: number;
  blockedSurahChangeCount: number;
  averageConfidence: number;
  processingSeconds: number;
  realtimeFactor: number;
  detectedAyahCount: number;
  inferredAyahCount: number;
  rescuedAyahCount: number;
  forcedAlignedAyahCount: number;
  groupCount: number;
  unmatchedSeconds: number;
  primaryWindowCount: number;
  rescueWindowCount: number;
  onnxInferenceCount: number;
  reanalyzedRegionCount: number;
  localSearchInferenceCount: number;
  globalSearchInferenceCount: number;
  whisperInferenceCount: number;
  whisperAudioSeconds: number;
  whisperRecoveredRegionCount: number;
  whisperRefinedRegionCount: number;
  whisperAmbiguousRegionCount: number;
  whisperRejectedRegionCount: number;
  whisperRuntime?: AlignmentResult["processing"]["whisperRuntime"];
  forcedAlignmentAttemptCount: number;
  forcedAlignmentCount: number;
  coverageBeforeRescueRatio: number;
  coverageAfterRescueRatio: number;
  rescueCoverageGainRatio: number;
  estimatedPeakMemoryBytes?: number;
  moduleTimingsMs: ProcessingModuleTimings;
  optionalComponentUnavailable: boolean;
}

export interface BenchmarkMetricDelta {
  score: number;
  quality: number;
  speed: number;
  coverage: number;
  confidence: number;
  detected: number;
  inferred: number;
  rescued: number;
  jumps: number;
  blockedSurahChanges: number;
  processingSeconds: number;
  onnxInferences: number;
  rescueWindows: number;
  forcedAlignments: number;
  whisperInferences: number;
  whisperAudioSeconds: number;
  whisperRecovered: number;
  whisperRefined: number;
  whisperRejected: number;
}

export interface BenchmarkRun {
  id: string;
  profileId: string;
  profileLabel: string;
  description: string;
  expectedCost: BenchmarkProfile["expectedCost"];
  category?: BenchmarkCategory;
  moduleId?: BenchmarkProfile["moduleId"];
  comparisonBaseProfileId?: string;
  reuseFromProfileId?: string;
  reusedFromRunId?: string;
  startedAt: string;
  completedAt?: string;
  status: "pending" | "running" | "completed" | "failed" | "cancelled";
  options: AnalyzeOptions;
  result?: AlignmentResult;
  metrics?: BenchmarkMetrics;
  logs: ProcedureLogEntry[];
  error?: string;
}

export interface BenchmarkSession {
  id: string;
  type: "benchmark";
  createdAt: string;
  completedAt?: string;
  file: {
    name: string;
    size: number;
    type: string;
    duration: number | null;
  };
  baseOptions: AnalyzeOptions;
  selection?: BenchmarkSelection;
  runs: BenchmarkRun[];
  bestRunId?: string;
  status: "running" | "completed" | "cancelled" | "failed";
}

function cloneOptions(options: AnalyzeOptions): AnalyzeOptions {
  return structuredClone(options);
}

function withOverrides(
  base: AnalyzeOptions,
  overrides: Partial<AnalyzeOptions> & {
    confidence?: AnalyzeOptions["confidence"];
    inference?: AnalyzeOptions["inference"];
    adaptiveActivity?: AnalyzeOptions["adaptiveActivity"];
    rescue?: AnalyzeOptions["rescue"];
    performance?: AnalyzeOptions["performance"];
    sequence?: AnalyzeOptions["sequence"];
  }
): AnalyzeOptions {
  const value = cloneOptions(base);
  return {
    ...value,
    ...overrides,
    confidence: { ...(value.confidence ?? {}), ...(overrides.confidence ?? {}) },
    inference: { ...(value.inference ?? {}), ...(overrides.inference ?? {}) },
    adaptiveActivity: { ...(value.adaptiveActivity ?? {}), ...(overrides.adaptiveActivity ?? {}) },
    rescue: { ...(value.rescue ?? {}), ...(overrides.rescue ?? {}) },
    performance: { ...(value.performance ?? {}), ...(overrides.performance ?? {}) },
    sequence: { ...(value.sequence ?? {}), ...(overrides.sequence ?? {}) }
  };
}

const COMMON_PERFORMANCE = {
  useAllCpuThreads: true,
  warmupModel: true,
  reuseInferenceBuffers: true,
  enableProfiling: true
} as const;

/** Profil par défaut et référence de toutes les comparaisons de composants. */
export function balancedContinuousOptions(baseOptions: AnalyzeOptions): AnalyzeOptions {
  return withOverrides(baseOptions, {
    precision: "balanced",
    trimSilence: true,
    adaptiveActivity: {
      enabled: true,
      marginDb: 7.5,
      noisePercentile: 0.18,
      minimumSilenceSeconds: 0.75,
      paddingSeconds: 0.65
    },
    rescue: {
      enabled: true,
      engineMode: "tilawa-segmented",
      multiScaleWindowSeconds: [7, 10, 16],
      maximumPasses: 2,
      maximumWindowsPerRegion: 5,
      localSearchFirst: true,
      globalSearchFallback: false,
      specialPhraseDetection: true,
      forcedAlignment: "off",
      recitationSegmenter: "heuristic",
      whisperFallback: "off"
    },
    sequence: {
      strategy: "continuous",
      strictSurahLock: true,
      requireBreakForSurahChange: true,
      continuityWeight: 1.2,
      topKCandidates: 8
    },
    performance: COMMON_PERFORMANCE,
    includeRawEvidence: false
  });
}

/** Profils d'usage finaux : différences fonctionnelles nettes, sans profils de bruit redondants. */
export function createBenchmarkProfiles(baseOptions: AnalyzeOptions): BenchmarkProfile[] {
  const balanced = balancedContinuousOptions(baseOptions);
  return [
    {
      id: "fast-baseline",
      label: "Rapide — référence",
      description: "Une seule passe rapide, sans secours ni alignement final. Sert de référence de vitesse.",
      expectedCost: "faible",
      category: "usage-profile",
      options: withOverrides(balanced, {
        precision: "fast",
        rescue: { enabled: false, engineMode: "tilawa", forcedAlignment: "off", whisperFallback: "off" },
        sequence: { strategy: "continuous", continuityWeight: 1.1, topKCandidates: 5 },
        performance: COMMON_PERFORMANCE
      })
    },
    {
      id: "balanced-continuous",
      label: "Équilibré — continu",
      description: "Profil recommandé par défaut : continuité stricte, secours local limité et coût maîtrisé.",
      expectedCost: "moyen",
      category: "usage-profile",
      options: balanced
    },
    {
      id: "balanced-salah",
      label: "Équilibré — ṣalāh",
      description: "Même base que le profil recommandé, avec machine à états de la prière et ruptures liturgiques.",
      expectedCost: "moyen",
      category: "usage-profile",
      options: withOverrides(balanced, {
        adaptiveActivity: { minimumSilenceSeconds: 0.65 },
        rescue: { multiScaleWindowSeconds: [4, 7, 10, 16], specialPhraseDetection: true },
        sequence: { strategy: "salah", continuityWeight: 1.35 }
      })
    },
    {
      id: "targeted-multiscale",
      label: "Multi-échelles ciblé",
      description: "Réanalyse uniquement les zones inconnues ou ambiguës avec davantage de tailles de fenêtres.",
      expectedCost: "élevé",
      category: "usage-profile",
      options: withOverrides(balanced, {
        rescue: {
          enabled: true,
          multiScaleWindowSeconds: [4, 7, 10, 16, 24],
          maximumPasses: 3,
          maximumWindowsPerRegion: 7,
          contextPaddingSeconds: 3,
          globalSearchFallback: false,
          forcedAlignment: "off"
        },
        sequence: { continuityWeight: 1.3, topKCandidates: 10 },
        confidence: { rescueMinimum: 0.38 },
        includeRawEvidence: true
      })
    },
    {
      id: "targeted-precise",
      label: "Précis ciblé",
      description: "Passe principale précise et secours ciblé, sans alignement CTC tant que ce module ne produit aucun alignement valide.",
      expectedCost: "très élevé",
      category: "usage-profile",
      options: withOverrides(balanced, {
        precision: "precise",
        rescue: {
          enabled: true,
          engineMode: "hybrid",
          multiScaleWindowSeconds: [4, 7, 10, 16, 24],
          maximumPasses: 2,
          maximumWindowsPerRegion: 6,
          globalSearchFallback: false,
          forcedAlignment: "off",
          recitationSegmenter: "heuristic",
          whisperFallback: "off"
        },
        sequence: { continuityWeight: 1.4, topKCandidates: 10 },
        includeRawEvidence: true
      })
    }
  ];
}

export function createModuleAblationProfiles(
  baseOptions: AnalyzeOptions,
  selectedModules: BenchmarkModuleId[],
  canReuseUsageBaseline: boolean
): BenchmarkProfile[] {
  if (!selectedModules.length) return [];
  const balanced = balancedContinuousOptions(baseOptions);
  const output: BenchmarkProfile[] = [{
    id: "module-baseline",
    label: "Référence composants — Équilibré continu",
    description: "Référence commune. Toutes les autres lignes ne modifient qu'un module par rapport à celle-ci.",
    expectedCost: "moyen",
    category: "module-ablation",
    moduleId: "baseline",
    options: balanced,
    reuseFromProfileId: canReuseUsageBaseline ? "balanced-continuous" : undefined
  }];

  const add = (profile: BenchmarkProfile) => output.push({
    ...profile,
    category: "module-ablation",
    comparisonBaseProfileId: "module-baseline"
  });

  for (const moduleId of selectedModules) {
    switch (moduleId) {
      case "adaptive-vad":
        add({
          id: "module-no-adaptive-vad",
          label: "Ablation — sans VAD adaptatif",
          description: "Désactive uniquement l'estimation adaptative du bruit afin de mesurer son apport et son coût.",
          expectedCost: "moyen",
          category: "module-ablation",
          moduleId,
          options: withOverrides(balanced, { adaptiveActivity: { enabled: false } })
        });
        break;
      case "strict-surah-lock":
        add({
          id: "module-no-surah-lock",
          label: "Ablation — sans verrou de sourate",
          description: "Désactive uniquement le verrou strict pour mesurer les changements de sourate et sauts qu'il empêche.",
          expectedCost: "moyen",
          category: "module-ablation",
          moduleId,
          options: withOverrides(balanced, {
            sequence: { strictSurahLock: false, requireBreakForSurahChange: false, unresolvedWithinLockedSurah: false }
          })
        });
        break;
      case "multi-scale-rescue":
        add({
          id: "module-no-rescue",
          label: "Ablation — sans secours multi-échelles",
          description: "Désactive uniquement la réanalyse des zones inconnues. Le delta indique ce que le secours récupère réellement.",
          expectedCost: "moyen",
          category: "module-ablation",
          moduleId,
          options: withOverrides(balanced, { rescue: { enabled: false, forcedAlignment: "off" } })
        });
        break;
      case "salah-state-machine":
        add({
          id: "module-salah-state-machine",
          label: "Composant — machine à états ṣalāh",
          description: "Active uniquement la stratégie ṣalāh par rapport à la référence continue.",
          expectedCost: "moyen",
          category: "module-ablation",
          moduleId,
          options: withOverrides(balanced, { sequence: { strategy: "salah", continuityWeight: 1.35 } })
        });
        break;
      case "forced-alignment":
        add({
          id: "module-full-forced-alignment",
          label: "Expérimental — alignement CTC complet",
          description: "CTC est désactivé par défaut. Ce test expérimental mesure son coût et son taux réel de réussite.",
          expectedCost: "élevé",
          category: "module-ablation",
          moduleId,
          options: withOverrides(balanced, { rescue: { forcedAlignment: "all" } })
        });
        break;
      case "global-rescue-search":
        add({
          id: "module-global-rescue-search",
          label: "Composant — secours global après échec local",
          description: "Autorise une recherche globale uniquement lorsqu'aucun candidat local n'a été accepté.",
          expectedCost: "élevé",
          category: "module-ablation",
          moduleId,
          options: withOverrides(balanced, { rescue: { globalSearchFallback: true } })
        });
        break;
      case "external-recitation-segmenter":
        add({
          id: "module-external-segmenter",
          label: "Composant optionnel — Recitation Segmenter V2",
          description: "Demande le segmentateur externe. Les avertissements indiquent s'il n'est pas relié au moteur.",
          expectedCost: "élevé",
          category: "module-ablation",
          moduleId,
          options: withOverrides(balanced, { rescue: { recitationSegmenter: "external" } })
        });
        break;
      case "whisper-quran":
        add({
          id: "module-whisper-quran",
          label: "Composant — Faster-Whisper Quran local",
          description: "Active Faster-Whisper uniquement sur les régions toujours non résolues, puis limite la comparaison à la sourate verrouillée.",
          expectedCost: "très élevé",
          category: "module-ablation",
          moduleId,
          options: withOverrides(balanced, {
            rescue: {
              whisperFallback: "faster-whisper-local",
              whisperBeamSize: 1,
              whisperWordTimestamps: false,
              whisperVadFilter: true,
              whisperMaximumRegionSeconds: 12,
              whisperMaximumRegions: 8,
              whisperMaximumTotalSeconds: 90
            }
          })
        });
        break;
    }
  }
  return output;
}

export function createBenchmarkSuite(baseOptions: AnalyzeOptions, selection: BenchmarkSelection): BenchmarkProfile[] {
  const usage = selection.includeUsageProfiles ? createBenchmarkProfiles(baseOptions) : [];
  const modules = selection.includeModuleAblation
    ? createModuleAblationProfiles(baseOptions, selection.modules, usage.some((item) => item.id === "balanced-continuous"))
    : [];
  return [...usage, ...modules];
}

interface TimelineReference {
  ref: AyahReference;
  episodeId?: string;
}

function timelineRefs(result: AlignmentResult): TimelineReference[] {
  const output: TimelineReference[] = [];
  for (const segment of result.segments) {
    if (segment.type === "ayah") {
      output.push({ ref: { surah: segment.surah, ayah: segment.ayah }, episodeId: segment.episodeId });
    } else if (segment.type === "ayah-group") {
      for (const ref of segment.ayahs) output.push({ ref, episodeId: segment.episodeId });
    }
  }
  return output;
}

function transitionStats(result: AlignmentResult): {
  continuityRatio: number;
  suspiciousJumpCount: number;
  surahChangeCount: number;
  confirmedSurahChangeCount: number;
  unconfirmedSurahChangeCount: number;
  largeForwardJumpCount: number;
  backtrackCount: number;
  repeatCount: number;
} {
  const refs = timelineRefs(result);
  if (refs.length < 2) {
    return {
      continuityRatio: refs.length ? 1 : 0,
      suspiciousJumpCount: 0,
      surahChangeCount: 0,
      confirmedSurahChangeCount: 0,
      unconfirmedSurahChangeCount: 0,
      largeForwardJumpCount: 0,
      backtrackCount: 0,
      repeatCount: 0
    };
  }
  let coherent = 0;
  let comparableTransitions = 0;
  let surahChanges = 0;
  let confirmedSurahChanges = 0;
  let unconfirmedSurahChanges = 0;
  let largeForward = 0;
  let backtracks = 0;
  let repeats = 0;
  for (let index = 1; index < refs.length; index += 1) {
    const previous = refs[index - 1]!;
    const current = refs[index]!;
    const episodeChanged = Boolean(
      previous.episodeId && current.episodeId && previous.episodeId !== current.episodeId
    );
    if (current.ref.surah !== previous.ref.surah) {
      surahChanges += 1;
      if (episodeChanged) confirmedSurahChanges += 1;
      else unconfirmedSurahChanges += 1;
      continue;
    }
    // Une nouvelle rakʿah ou un nouvel épisode ne doit pas pénaliser la continuité interne.
    if (episodeChanged) continue;
    comparableTransitions += 1;
    const delta = current.ref.ayah - previous.ref.ayah;
    if (delta === 0) repeats += 1;
    if (delta >= -1 && delta <= 2) coherent += 1;
    if (delta > 5) largeForward += 1;
    if (delta < -1) backtracks += 1;
  }
  return {
    continuityRatio: comparableTransitions ? coherent / comparableTransitions : 1,
    suspiciousJumpCount: unconfirmedSurahChanges + largeForward + backtracks,
    surahChangeCount: surahChanges,
    confirmedSurahChangeCount: confirmedSurahChanges,
    unconfirmedSurahChangeCount: unconfirmedSurahChanges,
    largeForwardJumpCount: largeForward,
    backtrackCount: backtracks,
    repeatCount: repeats
  };
}

export function calculateBenchmarkMetrics(result: AlignmentResult): BenchmarkMetrics {
  const duration = Math.max(0.001, result.audio.duration);
  const recognized = Math.min(duration, Math.max(0, result.summary.recognizedDuration));
  const totalAyahs = Math.max(1, result.summary.detectedAyahCount + result.summary.inferredAyahCount);
  const directRatio = result.summary.detectedAyahCount / totalAyahs;
  const inferredRatio = result.summary.inferredAyahCount / totalAyahs;
  const coverage = recognized / duration;
  const transitions = transitionStats(result);
  const processingSeconds = result.processing.elapsedMs / 1000;
  const realtimeFactor = processingSeconds / duration;
  const unresolvedSegmentCount = result.segments.filter((segment) => segment.type === "unmatched" && segment.reason !== "silence").length;
  const unresolvedPenaltyBase = Math.max(1, result.segments.length);
  const jumpPenaltyBase = Math.max(1, totalAyahs);

  const transitionCount = Math.max(1, totalAyahs - 1);
  const unconfirmedSurahChangeRate = transitions.unconfirmedSurahChangeCount / transitionCount;
  const largeForwardRate = transitions.largeForwardJumpCount / transitionCount;
  const backtrackRate = transitions.backtrackCount / transitionCount;
  const unresolvedRatio = unresolvedSegmentCount / unresolvedPenaltyBase;
  const jumpRate = transitions.suspiciousJumpCount / transitionCount;

  const baseQuality =
    coverage * 0.18
    + result.summary.averageConfidence * 0.16
    + directRatio * 0.18
    + transitions.continuityRatio * 0.28
    + Math.max(0, 1 - unresolvedRatio) * 0.08
    + Math.max(0, 1 - inferredRatio) * 0.06
    + Math.max(0, 1 - jumpRate) * 0.06;

  // Les changements de sourate et grands sauts non confirmés sont des erreurs majeures,
  // pas de simples défauts compensables par une couverture artificiellement élevée.
  const coherenceMultiplier = Math.max(0.12,
    1
    - unconfirmedSurahChangeRate * 3.2
    - largeForwardRate * 2.0
    - backtrackRate * 1.6
  );
  let quality = 100 * Math.max(0, Math.min(1, baseQuality * coherenceMultiplier));
  if (transitions.continuityRatio < 0.5) quality = Math.min(quality, 42);
  if (unconfirmedSurahChangeRate > 0.25) quality = Math.min(quality, 35);
  if (unconfirmedSurahChangeRate > 0.5) quality = Math.min(quality, 20);
  const speedScore = 100 * Math.exp(-0.45 * realtimeFactor);
  const optionalComponentUnavailable = result.warnings.some((warning) => warning.code === "OPTIONAL_ENGINE_UNAVAILABLE");
  const heuristicScore = optionalComponentUnavailable
    ? Math.min(10, quality * 0.1)
    : quality * 0.78 + speedScore * 0.22;
  const coverageBefore = result.processing.coverageBeforeRescueRatio ?? coverage;
  const coverageAfter = result.processing.coverageAfterRescueRatio ?? coverage;

  return {
    heuristicScore,
    qualityScore: quality,
    speedScore,
    coverageRatio: coverage,
    directDetectionRatio: directRatio,
    inferredRatio,
    continuityRatio: transitions.continuityRatio,
    suspiciousJumpCount: transitions.suspiciousJumpCount,
    surahChangeCount: transitions.surahChangeCount,
    confirmedSurahChangeCount: transitions.confirmedSurahChangeCount,
    unconfirmedSurahChangeCount: transitions.unconfirmedSurahChangeCount,
    largeForwardJumpCount: transitions.largeForwardJumpCount,
    backtrackCount: transitions.backtrackCount,
    repeatCount: transitions.repeatCount,
    unresolvedSegmentCount,
    blockedSurahChangeCount: result.processing.blockedSurahChangeCount ?? 0,
    averageConfidence: result.summary.averageConfidence,
    processingSeconds,
    realtimeFactor,
    detectedAyahCount: result.summary.detectedAyahCount,
    inferredAyahCount: result.summary.inferredAyahCount,
    rescuedAyahCount: result.summary.rescuedAyahCount ?? 0,
    forcedAlignedAyahCount: result.summary.forcedAlignedAyahCount ?? 0,
    groupCount: result.summary.groupCount,
    unmatchedSeconds: result.summary.unmatchedDuration,
    primaryWindowCount: result.processing.primaryWindowCount ?? result.processing.analyzedWindowCount,
    rescueWindowCount: result.processing.rescueWindowCount ?? 0,
    onnxInferenceCount: result.processing.onnxInferenceCount ?? result.processing.analyzedWindowCount,
    reanalyzedRegionCount: result.processing.reanalyzedRegionCount ?? 0,
    localSearchInferenceCount: result.processing.localSearchInferenceCount ?? 0,
    globalSearchInferenceCount: result.processing.globalSearchInferenceCount ?? result.processing.analyzedWindowCount,
    whisperInferenceCount: result.processing.whisperInferenceCount ?? 0,
    whisperAudioSeconds: result.processing.whisperAudioSeconds ?? 0,
    whisperRecoveredRegionCount: result.processing.whisperRecoveredRegionCount ?? 0,
    whisperRefinedRegionCount: result.processing.whisperRefinedRegionCount ?? 0,
    whisperAmbiguousRegionCount: result.processing.whisperAmbiguousRegionCount ?? 0,
    whisperRejectedRegionCount: result.processing.whisperRejectedRegionCount ?? 0,
    whisperRuntime: result.processing.whisperRuntime,
    forcedAlignmentAttemptCount: result.processing.forcedAlignmentAttemptCount ?? 0,
    forcedAlignmentCount: result.processing.forcedAlignmentCount ?? 0,
    coverageBeforeRescueRatio: coverageBefore,
    coverageAfterRescueRatio: coverageAfter,
    rescueCoverageGainRatio: coverageAfter - coverageBefore,
    estimatedPeakMemoryBytes: result.processing.estimatedPeakMemoryBytes,
    moduleTimingsMs: result.processing.moduleTimingsMs ?? {},
    optionalComponentUnavailable
  };
}

export function calculateMetricDelta(metrics: BenchmarkMetrics, baseline: BenchmarkMetrics): BenchmarkMetricDelta {
  return {
    score: metrics.heuristicScore - baseline.heuristicScore,
    quality: metrics.qualityScore - baseline.qualityScore,
    speed: metrics.speedScore - baseline.speedScore,
    coverage: metrics.coverageRatio - baseline.coverageRatio,
    confidence: metrics.averageConfidence - baseline.averageConfidence,
    detected: metrics.detectedAyahCount - baseline.detectedAyahCount,
    inferred: metrics.inferredAyahCount - baseline.inferredAyahCount,
    rescued: metrics.rescuedAyahCount - baseline.rescuedAyahCount,
    jumps: metrics.suspiciousJumpCount - baseline.suspiciousJumpCount,
    blockedSurahChanges: metrics.blockedSurahChangeCount - baseline.blockedSurahChangeCount,
    processingSeconds: metrics.processingSeconds - baseline.processingSeconds,
    onnxInferences: metrics.onnxInferenceCount - baseline.onnxInferenceCount,
    rescueWindows: metrics.rescueWindowCount - baseline.rescueWindowCount,
    forcedAlignments: metrics.forcedAlignmentCount - baseline.forcedAlignmentCount,
    whisperInferences: metrics.whisperInferenceCount - baseline.whisperInferenceCount,
    whisperAudioSeconds: metrics.whisperAudioSeconds - baseline.whisperAudioSeconds,
    whisperRecovered: metrics.whisperRecoveredRegionCount - baseline.whisperRecoveredRegionCount,
    whisperRefined: metrics.whisperRefinedRegionCount - baseline.whisperRefinedRegionCount,
    whisperRejected: metrics.whisperRejectedRegionCount - baseline.whisperRejectedRegionCount
  };
}

export function rankCompletedRuns(runs: BenchmarkRun[]): BenchmarkRun[] {
  return runs
    .filter((run): run is BenchmarkRun & { metrics: BenchmarkMetrics } => run.status === "completed" && Boolean(run.metrics))
    .sort((a, b) => b.metrics.heuristicScore - a.metrics.heuristicScore);
}

export function resolvedOptionsSummary(options: AnalyzeOptions | ResolvedAnalyzeOptions): Record<string, unknown> {
  return {
    precision: options.precision,
    searchMode: options.searchMode,
    trimSilence: options.trimSilence,
    adaptiveActivity: options.adaptiveActivity,
    rescue: options.rescue,
    inference: options.inference,
    sequence: options.sequence,
    confidence: options.confidence,
    performance: options.performance
  };
}

function number(value: number, digits = 1): string {
  return Number.isFinite(value) ? value.toFixed(digits) : "—";
}

function percent(value: number): string {
  return `${Math.round(value * 100)} %`;
}

/** Texte volontairement redondant et structuré pour être collé dans une conversation avec une IA. */
export function formatBenchmarkForAssistant(session: BenchmarkSession): string {
  const ranked = rankCompletedRuns(session.runs);
  const lines = [
    "# Quran Audio Aligner — résultat de benchmark",
    "",
    `- Fichier : ${session.file.name}`,
    `- Taille : ${session.file.size} octets`,
    `- Durée audio : ${session.file.duration == null ? "inconnue" : `${session.file.duration.toFixed(3)} s`}`,
    `- Date : ${session.createdAt}`,
    `- État : ${session.status}`,
    `- Sélection : ${JSON.stringify(session.selection ?? {}, null, 2)}`,
    "",
    "## Classement",
    "",
    "| Rang | Catégorie | Profil | Score | Qualité | Vitesse | Couverture | Confiance | Détectés | Déduits | Secourus | Sauts | Temps | Temps réel | Inférences ONNX | Fenêtres secours |",
    "|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|"
  ];
  ranked.forEach((run, index) => {
    const m = run.metrics!;
    lines.push(`| ${index + 1} | ${run.category ?? "usage-profile"} | ${run.profileLabel} | ${number(m.heuristicScore)} | ${number(m.qualityScore)} | ${number(m.speedScore)} | ${percent(m.coverageRatio)} | ${percent(m.averageConfidence)} | ${m.detectedAyahCount} | ${m.inferredAyahCount} | ${m.rescuedAyahCount} | ${m.suspiciousJumpCount} | ${number(m.processingSeconds)} s | × ${number(m.realtimeFactor, 2)} | ${m.onnxInferenceCount} | ${m.rescueWindowCount} |`);
  });

  lines.push("", "## Détails exploitables par profil");
  for (const run of session.runs) {
    lines.push("", `### ${run.profileLabel}`, "", `- ID : ${run.profileId}`, `- Catégorie : ${run.category ?? "usage-profile"}`, `- État : ${run.status}`);
    if (run.metrics) {
      const m = run.metrics;
      lines.push(
        `- Score équilibré / qualité / vitesse : ${number(m.heuristicScore)} / ${number(m.qualityScore)} / ${number(m.speedScore)}`,
        `- Couverture avant secours / après secours / finale : ${percent(m.coverageBeforeRescueRatio)} / ${percent(m.coverageAfterRescueRatio)} / ${percent(m.coverageRatio)}`,
        `- Détectés / déduits / secourus / alignés : ${m.detectedAyahCount} / ${m.inferredAyahCount} / ${m.rescuedAyahCount} / ${m.forcedAlignedAyahCount}`,
        `- Continuité / sauts / changements confirmés / non confirmés / retours : ${percent(m.continuityRatio)} / ${m.suspiciousJumpCount} / ${m.confirmedSurahChangeCount} / ${m.unconfirmedSurahChangeCount} / ${m.backtrackCount}`,
        `- Changements de sourate bloqués / non résolus : ${m.blockedSurahChangeCount} / ${m.unresolvedSegmentCount}`,
        `- Fenêtres principales / secours / régions réanalysées : ${m.primaryWindowCount} / ${m.rescueWindowCount} / ${m.reanalyzedRegionCount}`,
        `- Inférences ONNX / locales / globales / Whisper : ${m.onnxInferenceCount} / ${m.localSearchInferenceCount} / ${m.globalSearchInferenceCount} / ${m.whisperInferenceCount}`,
        `- Whisper audio / inconnues récupérées / ambiguës testées / raffinées / rejetées : ${number(m.whisperAudioSeconds)} s / ${m.whisperRecoveredRegionCount} / ${m.whisperAmbiguousRegionCount} / ${m.whisperRefinedRegionCount} / ${m.whisperRejectedRegionCount}`,
        `- Runtime Whisper : ${m.whisperRuntime ? `${m.whisperRuntime.device}/${m.whisperRuntime.computeType} — ${m.whisperRuntime.model}` : "non utilisé"}`,
        `- Composant optionnel disponible : ${m.optionalComponentUnavailable ? "non" : "oui"}`,
        `- Alignements CTC tentés / réussis : ${m.forcedAlignmentAttemptCount} / ${m.forcedAlignmentCount}`,
        `- Temps total / facteur réel : ${number(m.processingSeconds)} s / × ${number(m.realtimeFactor, 2)}`,
        `- Temps par module (ms) : ${JSON.stringify(m.moduleTimingsMs)}`,
        `- Mémoire estimée : ${m.estimatedPeakMemoryBytes == null ? "non disponible" : `${m.estimatedPeakMemoryBytes} octets`}`
      );
    }
    if (run.error) lines.push(`- Erreur : ${run.error}`);
    lines.push("", "Paramètres :", "```json", JSON.stringify(resolvedOptionsSummary(run.options), null, 2), "```");
  }
  return lines.join("\n");
}
