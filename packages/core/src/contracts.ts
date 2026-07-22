import type {
  AnalysisProgress,
  AyahCandidate,
  AyahPosition,
  AyahReference,
  SpecialLabel,
  WhisperWordTimestamp
} from "@quran-aligner/shared";

export interface PredictionHint {
  previous?: AyahReference;
  next?: AyahReference;
  allowedRefs?: AyahReference[];
  localOnly?: boolean;
  topK?: number;
  pass?: "primary" | "rescue";
  scaleSeconds?: number;
}

export interface QuranPrediction {
  surah: number;
  ayah: number;
  ayahEnd: number | null;
  score: number;
  transcript?: string;
  candidates?: AyahCandidate[];
  position?: AyahPosition;
  tokenCount?: number;
  timeSteps?: number;
  specialLabel?: SpecialLabel;
  specialConfidence?: number;
  wordTimestamps?: WhisperWordTimestamp[];
  transcriptionElapsedMs?: number;
  whisperRuntime?: {
    device: "cpu" | "cuda" | "unknown";
    computeType: string;
    model: string;
  };
}

export interface ForcedAlignmentBoundary {
  ref: AyahReference;
  startRatio: number;
  endRatio: number;
  confidence: number;
}

export interface WindowPredictor {
  predict(audio: Float32Array, hint?: PredictionHint): Promise<QuranPrediction>;
  align?(audio: Float32Array, refs: AyahReference[]): Promise<ForcedAlignmentBoundary[]>;
}

export type ProgressCallback = (progress: AnalysisProgress) => void;

export interface AnalyzePcmContext {
  predictor: WindowPredictor;
  fallbackPredictor?: WindowPredictor;
  modelVersion: string;
  backend: "webgpu" | "wasm-multithread" | "wasm" | "node" | "unknown";
  onProgress?: ProgressCallback;
  signal?: AbortSignal;
  optionalEngines?: {
    recitationSegmenterAvailable?: boolean;
    whisperQuranAvailable?: boolean;
  };
}
