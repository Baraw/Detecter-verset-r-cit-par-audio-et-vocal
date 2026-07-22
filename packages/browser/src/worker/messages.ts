import type {
  AlignmentResult,
  AnalysisProgress,
  AnalyzeOptions,
  AudioMetadata,
  BrowserAlignerConfig
} from "@quran-aligner/shared";

export type WorkerRequest =
  | { type: "init"; requestId: string; config: Required<BrowserAlignerConfig> }
  | {
      type: "analyze";
      requestId: string;
      audio: Float32Array;
      audioMetadata: Omit<AudioMetadata, "duration" | "processingSampleRate" | "channels">;
      options: AnalyzeOptions;
    }
  | { type: "cancel"; requestId: string }
  | { type: "dispose"; requestId: string };

export type WorkerResponse =
  | { type: "ready"; requestId: string; backend: string }
  | { type: "progress"; requestId: string; progress: AnalysisProgress }
  | { type: "complete"; requestId: string; result: AlignmentResult }
  | { type: "cancelled"; requestId: string }
  | {
      type: "error";
      requestId: string;
      error: {
        code: string;
        message: string;
        recoverable: boolean;
        details?: unknown;
      };
    };
