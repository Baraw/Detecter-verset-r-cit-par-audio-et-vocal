export type QuranAlignerErrorCode =
  | "FILE_REQUIRED"
  | "FILE_TOO_LARGE"
  | "AUDIO_TOO_LONG"
  | "UNSUPPORTED_CONTAINER"
  | "UNSUPPORTED_CODEC"
  | "AUDIO_DECODE_FAILED"
  | "INVALID_OPTIONS"
  | "MODEL_MANIFEST_FAILED"
  | "MODEL_ASSETS_MISSING"
  | "MODEL_DOWNLOAD_FAILED"
  | "MODEL_INTEGRITY_FAILED"
  | "MODEL_INCOMPATIBLE"
  | "WEBGPU_UNAVAILABLE"
  | "WASM_INITIALIZATION_FAILED"
  | "OUT_OF_MEMORY"
  | "ANALYSIS_CANCELLED"
  | "NO_QURAN_DETECTED"
  | "FFMPEG_UNAVAILABLE"
  | "INTERNAL_ERROR";

export class QuranAlignerError extends Error {
  readonly code: QuranAlignerErrorCode;
  readonly recoverable: boolean;
  readonly details?: unknown;

  constructor(
    code: QuranAlignerErrorCode,
    message: string,
    options: { recoverable?: boolean; details?: unknown; cause?: unknown } = {}
  ) {
    super(message, { cause: options.cause });
    this.name = "QuranAlignerError";
    this.code = code;
    this.recoverable = options.recoverable ?? false;
    this.details = options.details;
  }

  toJSON() {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      recoverable: this.recoverable,
      details: this.details
    };
  }
}

export function asQuranAlignerError(error: unknown): QuranAlignerError {
  if (error instanceof QuranAlignerError) return error;
  if (error instanceof Error) {
    return new QuranAlignerError("INTERNAL_ERROR", error.message, { cause: error });
  }
  return new QuranAlignerError("INTERNAL_ERROR", String(error));
}
