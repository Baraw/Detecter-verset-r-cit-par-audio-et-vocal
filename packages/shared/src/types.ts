export type SearchMode =
  | "automatic"
  | "single-surah"
  | "restricted-surahs"
  | "known-sequence"
  | "restricted-ranges";

export type RepetitionMode = "merge" | "preserve" | "first-only";
export type BoundaryPrecision = "fast" | "balanced" | "precise";
export type SequenceStrategy = "free" | "continuous" | "salah";
export type RescueEngineMode = "tilawa" | "tilawa-segmented" | "hybrid" | "maximum-local";
export type ConfidenceLevel = "high" | "medium" | "low" | "rejected";
export type SegmentSource =
  | "detected"
  | "inferred"
  | "rescued"
  | "forced-aligned"
  | "manually-confirmed"
  | "manually-edited";
export type BoundaryStatus = "exact" | "estimated" | "shared";

export type SpecialLabel =
  | "istiadhah"
  | "basmala"
  | "takbir"
  | "amin"
  | "sami-allahu-liman-hamidah"
  | "rabbana-lakal-hamd"
  | "salam"
  | "dhikr"
  | "dua"
  | "speech"
  | "silence"
  | "unknown";

export interface AyahReference {
  surah: number;
  ayah: number;
}

export interface AyahRange {
  surah: number;
  fromAyah: number;
  toAyah: number;
}

export interface TimeInterval {
  start: number;
  end: number;
}

export interface AyahPosition {
  startRatio: number;
  endRatio: number;
  matchedWords?: number;
  totalWords?: number;
  transcriptWords?: number;
}

export interface ConfidenceThresholds {
  high: number;
  medium: number;
  minimumAccepted: number;
  automaticInference: number;
  specialPhrase: number;
  rescueMinimum: number;
}

export interface InferenceOptions {
  enabled: boolean;
  maxMissingAyahs: number;
  minimumNeighborConfidence: number;
  minimumInferredConfidence: number;
  maximumGapSeconds: number;
  sameAyahBridgeEnabled: boolean;
  sameAyahBridgeMaximumGapSeconds: number;
  boundaryBridgeEnabled: boolean;
}

export interface AnalysisLimits {
  maxDurationSeconds: number;
  maxFileSizeBytes: number;
}

export interface AdaptiveActivityOptions {
  enabled: boolean;
  frameSeconds: number;
  noisePercentile: number;
  marginDb: number;
  minimumRms: number;
  maximumRmsThreshold: number;
  minimumSpeechSeconds: number;
  minimumSilenceSeconds: number;
  paddingSeconds: number;
  mergeGapSeconds: number;
  useSpectralChange: boolean;
}

export interface RescueOptions {
  enabled: boolean;
  engineMode: RescueEngineMode;
  multiScaleWindowSeconds: number[];
  maximumPasses: number;
  maximumRegions: number;
  maximumWindowsPerRegion: number;
  minimumRegionSeconds: number;
  maximumRegionSeconds: number;
  contextPaddingSeconds: number;
  localSearchFirst: boolean;
  globalSearchFallback: boolean;
  exposePartialPositions: boolean;
  specialPhraseDetection: boolean;
  recitationSegmenter: "off" | "heuristic" | "external";
  whisperFallback: "off" | "optional-adapter" | "faster-whisper-local";
  /** Taille du faisceau Faster-Whisper. 1 privilégie la vitesse, 5 la qualité. */
  whisperBeamSize: number;
  /** Demande les timestamps par mot au moteur de secours. */
  whisperWordTimestamps: boolean;
  /** Active le VAD Silero intégré à Faster-Whisper. */
  whisperVadFilter: boolean;
  /** Silence minimal utilisé par le VAD Faster-Whisper. */
  whisperVadMinimumSilenceMs: number;
  /** Durée audio maximale envoyée à Whisper pour une région ambiguë. */
  whisperMaximumRegionSeconds: number;
  /** Nombre maximal de régions envoyées à Whisper pour une analyse. */
  whisperMaximumRegions: number;
  /** Durée audio cumulée maximale envoyée à Whisper pour une analyse. */
  whisperMaximumTotalSeconds: number;
  forcedAlignment: "off" | "groups" | "all";
}

export interface PerformanceOptions {
  useAllCpuThreads: boolean;
  maxCpuThreads?: number;
  warmupModel: boolean;
  reuseInferenceBuffers: boolean;
  enableProfiling: boolean;
}

export interface SequenceOptions {
  strategy: SequenceStrategy;
  /** Interdit une nouvelle sourate au milieu d’un épisode sans rupture confirmée. */
  strictSurahLock: boolean;
  /** Exige une pause/formule/Fātiḥah avant d’autoriser un changement de sourate. */
  requireBreakForSurahChange: boolean;
  /** Nombre de segments utilisés pour confirmer la sourate d’un épisode. */
  episodeConsensusSegments: number;
  /** Nombre minimal de segments soutenant la sourate verrouillée. */
  minimumSurahConfirmations: number;
  /** Soutien agrégé minimal pour créer un verrou de sourate. */
  episodeMinimumSupport: number;
  /** Marge minimale entre les deux sourates les mieux classées. */
  episodeConsensusMargin: number;
  /** Marge sous laquelle des candidats acoustiques sont considérés ambigus. */
  ambiguousCandidateMargin: number;
  /** Autorise une frontière d’épisode après la fin de la Fātiḥah. */
  allowFatihaEpisodeBoundary: boolean;
  /** Conserve les zones douteuses dans la sourate courante au lieu de publier un saut. */
  unresolvedWithinLockedSurah: boolean;
  topKCandidates: number;
  continuityWeight: number;
  sameAyahBonus: number;
  nextAyahBonus: number;
  smallForwardBonus: number;
  previousAyahPenalty: number;
  distantJumpPenalty: number;
  surahChangePenalty: number;
  confirmedSurahChangeBonus: number;
  switchConfirmationWindows: number;
  minimumSwitchMargin: number;
  localSearchRadius: number;
  globalSearchUnlockFailures: number;
  maxSequentialGap: number;
  longSilenceSeconds: number;
  preserveRawPredictions: boolean;
  allowContextualCorrection: boolean;
}

export interface AnalyzeOptions {
  searchMode: SearchMode;
  surah?: number;
  surahs?: number[];
  ranges?: AyahRange[];
  expectedSurahCount?: number;
  precision?: BoundaryPrecision;
  repetitionMode?: RepetitionMode;
  allowBacktracking?: boolean;
  maxAyahsPerSharedInterval?: number;
  confidence?: Partial<ConfidenceThresholds>;
  inference?: Partial<InferenceOptions>;
  includeCandidates?: boolean;
  includeRawEvidence?: boolean;
  silenceRmsThreshold?: number;
  trimSilence?: boolean;
  minimumSilenceSeconds?: number;
  activityPaddingSeconds?: number;
  adaptiveActivity?: Partial<AdaptiveActivityOptions>;
  rescue?: Partial<RescueOptions>;
  performance?: Partial<PerformanceOptions>;
  sequence?: Partial<SequenceOptions>;
}

export interface ResolvedAnalyzeOptions {
  searchMode: SearchMode;
  surah?: number;
  surahs: number[];
  ranges: AyahRange[];
  expectedSurahCount?: number;
  precision: BoundaryPrecision;
  repetitionMode: RepetitionMode;
  allowBacktracking: boolean;
  maxAyahsPerSharedInterval: number;
  confidence: ConfidenceThresholds;
  inference: InferenceOptions;
  includeCandidates: boolean;
  includeRawEvidence: boolean;
  silenceRmsThreshold: number;
  trimSilence: boolean;
  minimumSilenceSeconds: number;
  activityPaddingSeconds: number;
  adaptiveActivity: AdaptiveActivityOptions;
  rescue: RescueOptions;
  performance: PerformanceOptions;
  sequence: SequenceOptions;
}

export interface AudioMetadata {
  name?: string;
  mimeType?: string;
  sizeBytes?: number;
  duration: number;
  originalSampleRate?: number;
  processingSampleRate: 16000;
  channels: 1;
  fingerprint?: string;
}

export interface AyahCandidate extends AyahReference {
  confidence: number;
  ayahEnd?: number | null;
  acousticScore?: number;
  contextualScore?: number;
  finalScore?: number;
  rawTextScore?: number;
  position?: AyahPosition;
}

export interface BaseSegment {
  id: string;
  /** Identifiant de l’épisode continu attribué par la résolution séquentielle. */
  episodeId?: string;
  /** Sourate verrouillée pour cet épisode, lorsque disponible. */
  lockedSurah?: number;
  start: number;
  end: number;
  confidence?: number;
  confidenceLevel?: ConfidenceLevel;
  source?: SegmentSource;
}

export interface AyahSegment extends BaseSegment {
  type: "ayah";
  surah: number;
  ayah: number;
  confidence: number;
  confidenceLevel: ConfidenceLevel;
  source: SegmentSource;
  repeatCount?: number;
  occurrences?: TimeInterval[];
  candidates?: AyahCandidate[];
  boundaryStatus: BoundaryStatus;
  position?: AyahPosition;
  rawPrediction?: AyahCandidate;
  resolutionReason?: string;
  transitionReason?: "repeat" | "correction" | "restart" | "continuation" | "inferred" | "surah-change" | "same-ayah-bridge" | "boundary-bridge";
  inference?: {
    reason: "sequential-gap" | "same-ayah-bridge" | "boundary-bridge";
    previous: string;
    next: string;
  };
}

export interface AyahGroupSegment extends BaseSegment {
  type: "ayah-group";
  ayahs: AyahReference[];
  confidence: number;
  confidenceLevel: ConfidenceLevel;
  source: SegmentSource;
  boundaryStatus: "shared";
  candidates?: AyahCandidate[];
  positions?: Array<{ ref: AyahReference; position?: AyahPosition }>;
}

export interface SpecialSegment extends BaseSegment {
  type: "special";
  label: SpecialLabel;
  source: SegmentSource;
  surahContext?: number;
  transcript?: string;
}

export interface UnmatchedSegment extends BaseSegment {
  type: "unmatched";
  reason:
    | "low-confidence"
    | "silence"
    | "non-quran-speech"
    | "partial-ayah"
    | "conflicting-candidates"
    | "continuous-surah-unresolved"
    | "unsupported-content"
    | "unknown";
  candidates?: AyahCandidate[];
  transcript?: string;
  /** Sourate dans laquelle la récitation reste verrouillée. */
  surahContext?: number;
  /** Versets locaux à réexaminer lors d’une passe plus précise. */
  possibleAyahs?: number[];
  rawPrediction?: AyahCandidate;
  resolutionReason?: string;
}

export type AlignmentSegment =
  | AyahSegment
  | AyahGroupSegment
  | SpecialSegment
  | UnmatchedSegment;

export interface RawEvidence {
  start: number;
  end: number;
  surah: number;
  ayah: number;
  ayahEnd: number | null;
  score: number;
  transcript?: string;
  candidates?: AyahCandidate[];
  accepted: boolean;
  rejectionReason?: string;
  pass?: "primary" | "rescue" | "forced-alignment";
  scaleSeconds?: number;
  position?: AyahPosition;
  tokenCount?: number;
  timeSteps?: number;
  specialLabel?: SpecialLabel;
}

export interface AlignmentSummary {
  detectedAyahCount: number;
  inferredAyahCount: number;
  rescuedAyahCount?: number;
  forcedAlignedAyahCount?: number;
  specialSegmentCount?: number;
  groupCount: number;
  unmatchedDuration: number;
  recognizedDuration: number;
  averageConfidence: number;
  detectedSurahs: number[];
}

export interface AlignmentWarning {
  code:
    | "LOW_CONFIDENCE"
    | "MODEL_ASSETS_MISSING"
    | "BROWSER_CODEC_FALLBACK"
    | "INFERRED_SEGMENTS_PRESENT"
    | "UNMATCHED_AUDIO_PRESENT"
    | "OUTSIDE_EXPECTED_RANGE"
    | "BOUNDARIES_ESTIMATED"
    | "OPTIONAL_ENGINE_UNAVAILABLE"
    | "FORCED_ALIGNMENT_PARTIAL"
    | "SURAH_LOCK_UNRESOLVED";
  message: string;
  segmentIds?: string[];
}

export interface ProcessingModuleTimings {
  activityMs?: number;
  primaryInferenceMs?: number;
  timelineMs?: number;
  rescueMs?: number;
  whisperMs?: number;
  sequenceMs?: number;
  forcedAlignmentMs?: number;
  finalizationMs?: number;
}

export interface ProcessingMetadata {
  backend: "webgpu" | "wasm-multithread" | "wasm" | "node" | "unknown";
  elapsedMs: number;
  windowSeconds: number;
  hopSeconds: number;
  /** Fenêtres principales réellement envoyées au modèle. */
  analyzedWindowCount: number;
  primaryWindowCount?: number;
  skippedSilentWindowCount: number;
  detectedActivityRegionCount?: number;
  skippedSilenceSeconds?: number;
  adaptiveNoiseFloorRms?: number;
  adaptiveSpeechThresholdRms?: number;
  rescuePassCount?: number;
  rescueWindowCount?: number;
  reanalyzedRegionCount?: number;
  localSearchInferenceCount?: number;
  globalSearchInferenceCount?: number;
  whisperInferenceCount?: number;
  whisperAudioSeconds?: number;
  whisperRecoveredRegionCount?: number;
  /** Régions déjà reconnues mais ambiguës réévaluées et acceptées par Whisper. */
  whisperRefinedRegionCount?: number;
  /** Régions reconnues jugées ambiguës et envoyées à Whisper. */
  whisperAmbiguousRegionCount?: number;
  whisperRejectedRegionCount?: number;
  whisperRuntime?: {
    device: "cpu" | "cuda" | "browser" | "unknown";
    computeType: string;
    model: string;
  };
  onnxInferenceCount?: number;
  forcedAlignmentAttemptCount?: number;
  forcedAlignmentCount?: number;
  specialPhraseCount?: number;
  episodeCount?: number;
  surahLockCount?: number;
  blockedSurahChangeCount?: number;
  lockedSurahUnresolvedCount?: number;
  coverageBeforeRescueRatio?: number;
  coverageAfterRescueRatio?: number;
  estimatedPeakMemoryBytes?: number;
  moduleTimingsMs?: ProcessingModuleTimings;
}

export interface AlignmentResult {
  schemaVersion: "1.0.0";
  engineVersion: string;
  modelVersion: string;
  audio: AudioMetadata;
  options: ResolvedAnalyzeOptions;
  segments: AlignmentSegment[];
  summary: AlignmentSummary;
  warnings: AlignmentWarning[];
  processing: ProcessingMetadata;
  rawEvidence?: RawEvidence[];
}

export type ProcessingPhase =
  | "validating-file"
  | "loading-model"
  | "decoding-audio"
  | "resampling-audio"
  | "detecting-activity"
  | "recognition"
  | "matching"
  | "rescue-analysis"
  | "special-phrases"
  | "boundary-refinement"
  | "forced-alignment"
  | "sequence-inference"
  | "finalizing"
  | "completed";

export interface AnalysisProgress {
  phase: ProcessingPhase;
  percent: number;
  processedSeconds?: number;
  totalSeconds?: number;
  message?: string;
}

export interface ModelManifestFile {
  name: string;
  url?: string;
  required: boolean;
  sha256?: string;
}

export interface ModelManifest {
  id: string;
  version: string;
  modelVersion: string;
  sampleRate: 16000;
  blankId: number;
  license: string;
  upstream?: string;
  files: ModelManifestFile[];
}

export interface QuranVerseRecord {
  surah: number;
  ayah: number;
  text_uthmani?: string;
  text?: string;
  text_clean?: string;
  surah_name?: string;
  surah_name_en?: string;
  phonemes?: string;
  phonemes_joined?: string;
  phonemes_joined_no_bsm?: string | null;
  phoneme_words?: string[];
  phoneme_token_ids?: number[];
  phoneme_token_ids_no_bsm?: number[] | null;
  word_token_ends?: number[];
}

export interface WhisperWordTimestamp {
  word: string;
  start: number;
  end: number;
  probability?: number;
}

export interface WhisperTranscriptSegment {
  start: number;
  end: number;
  text: string;
  averageLogProbability?: number;
  noSpeechProbability?: number;
  compressionRatio?: number;
  words?: WhisperWordTimestamp[];
}

export interface WhisperTranscriptionResult {
  text: string;
  language: string;
  languageProbability?: number;
  durationSeconds: number;
  segments: WhisperTranscriptSegment[];
  words: WhisperWordTimestamp[];
  elapsedMs: number;
  runtime: {
    device: "cpu" | "cuda" | "browser" | "unknown";
    computeType: string;
    model: string;
    requestedDevice?: "auto" | "cpu" | "cuda";
    fallbackReason?: string;
  };
}

export interface VoiceSearchOptions {
  /** Restreint la recherche à une ou plusieurs sourates. */
  surahs?: number[];
  /** Restreint la recherche à une liste précise de versets. */
  allowedRefs?: AyahReference[];
  resultCount?: number;
  minimumScore?: number;
  /** Durée maximale acceptée pour une requête de recherche vocale. */
  maxDurationSeconds?: number;
  beamSize?: number;
  wordTimestamps?: boolean;
  vadFilter?: boolean;
  vadMinimumSilenceMs?: number;
  /** Coupe uniquement les silences/bruits stables au début et à la fin avant transcription. */
  trimBoundarySilence?: boolean;
  /** Marge conservée autour de la parole après découpe des silences. */
  boundaryPaddingMs?: number;
  /** Active les réglages Faster-Whisper les plus rapides pour une courte recherche. */
  fastMode?: boolean;
  /** Supprime un suffixe transcrit qui dégrade nettement la correspondance coranique. */
  filterHallucinatedTail?: boolean;
}

export interface VoiceSearchMatch {
  surah: number;
  ayah: number;
  score: number;
  text: string;
  normalizedText: string;
  matchedTokenCount: number;
  queryTokenCount: number;
  verseTokenCount: number;
  startWord?: number;
  endWord?: number;
}

export interface VoiceSearchResult {
  /** Transcription nettoyée utilisée pour la recherche. */
  transcript: string;
  /** Transcription brute avant suppression d'un éventuel suffixe halluciné. */
  rawTranscript?: string;
  normalizedTranscript: string;
  words: WhisperWordTimestamp[];
  matches: VoiceSearchMatch[];
  elapsedMs: number;
  transcriptionMs: number;
  searchMs: number;
  runtime: WhisperTranscriptionResult["runtime"];
  engine?: "faster-whisper-local" | "browser-speech-recognition";
  trim?: {
    applied: boolean;
    startSeconds: number;
    endSeconds: number;
    originalDurationSeconds: number;
    analyzedDurationSeconds: number;
    thresholdRms?: number;
  };
  removedTranscriptTail?: string;
}

export interface LocalApiHealth {
  status: string;
  modelLoaded: boolean;
  whisper: {
    enabled: boolean;
    available: boolean;
    loaded: boolean;
    device: "cpu" | "cuda" | "unknown";
    computeType: string;
    model: string;
    requestedDevice?: "auto" | "cpu" | "cuda";
    fallbackReason?: string;
    error?: string;
  };
}

export interface BrowserAlignerConfig {
  modelBaseUrl: string;
  runtimeBaseUrl?: string;
  ffmpegBaseUrl?: string;
  backend?: "auto" | "webgpu" | "wasm";
  limits?: Partial<AnalysisLimits>;
}

export interface LocalApiConfig {
  endpoint: string;
  token?: string;
}
