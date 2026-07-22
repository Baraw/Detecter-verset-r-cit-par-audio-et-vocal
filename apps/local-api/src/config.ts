import { existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { DEFAULT_LIMITS } from "@quran-aligner/shared";

const appRoot = resolve(import.meta.dirname, "..");
const projectRoot = resolve(appRoot, "../..");

function resolveConfiguredPath(value: string): string {
  return isAbsolute(value) ? value : resolve(projectRoot, value);
}

function resolveFfmpegPath(): string {
  const explicit = process.env.QAA_FFMPEG_PATH?.trim();
  if (explicit) return explicit.includes("/") || explicit.includes("\\") || explicit.startsWith(".")
    ? resolveConfiguredPath(explicit)
    : explicit;
  const bundled = resolve(appRoot, "bin", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
  return existsSync(bundled) ? bundled : "ffmpeg";
}

export const config = {
  host: process.env.QAA_HOST ?? "127.0.0.1",
  port: Number(process.env.QAA_PORT ?? 17863),
  modelDir: resolve(process.env.QAA_MODEL_DIR ?? resolve(appRoot, "models")),
  ffmpegPath: resolveFfmpegPath(),
  token: process.env.QAA_TOKEN ?? "",
  executionProvider: process.env.QAA_EXECUTION_PROVIDER ?? "cpu",
  cpuThreads: Number(process.env.QAA_CPU_THREADS ?? 0),
  voiceSearchMaxDurationSeconds: Number(process.env.QAA_VOICE_SEARCH_MAX_DURATION_SECONDS ?? 60),
  whisper: {
    enabled: !/^(0|false|no)$/i.test(process.env.QAA_WHISPER_ENABLED ?? "1"),
    pythonPath: process.env.QAA_PYTHON,
    workerPath: resolve(process.env.QAA_WHISPER_WORKER_PATH ?? resolve(appRoot, "python/faster_whisper_worker.py")),
    modelDir: resolve(process.env.QAA_WHISPER_MODEL_DIR ?? resolve(appRoot, "models/optional/faster-whisper-base-ar-quran-ct2")),
    device: (process.env.QAA_WHISPER_DEVICE ?? "cpu") as "auto" | "cpu" | "cuda",
    cpuComputeType: (process.env.QAA_WHISPER_CPU_COMPUTE ?? "int8") as "int8" | "int8_float32",
    cudaComputeType: (process.env.QAA_WHISPER_CUDA_COMPUTE ?? "float16") as "float16" | "int8_float16",
    beamSize: Number(process.env.QAA_WHISPER_BEAM_SIZE ?? 5),
    requestTimeoutMs: Number(process.env.QAA_WHISPER_TIMEOUT_MS ?? 10 * 60 * 1000),
    sourceModelDir: resolve(projectRoot, "models/optional/whisper-quran-base-source")
  },
  allowedOrigins: (process.env.QAA_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
  limits: {
    maxDurationSeconds: Number(process.env.QAA_MAX_DURATION_SECONDS ?? DEFAULT_LIMITS.maxDurationSeconds),
    maxFileSizeBytes: Number(process.env.QAA_MAX_FILE_SIZE_BYTES ?? DEFAULT_LIMITS.maxFileSizeBytes)
  }
};

export function originAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  try {
    const url = new URL(origin);
    if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return true;
  } catch {
    return false;
  }
  return config.allowedOrigins.includes(origin);
}
