import { spawn } from "node:child_process";
import { QuranAlignerError } from "@quran-aligner/shared";

export async function decodeWithFfmpeg(
  input: Buffer,
  ffmpegPath: string,
  signal?: AbortSignal
): Promise<Float32Array> {
  return await new Promise<Float32Array>((resolve, reject) => {
    const child = spawn(
      ffmpegPath,
      [
        "-hide_banner",
        "-loglevel", "error",
        "-i", "pipe:0",
        "-vn",
        "-ac", "1",
        "-ar", "16000",
        "-f", "f32le",
        "pipe:1"
      ],
      { windowsHide: true }
    );

    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));

    const onAbort = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", onAbort, { once: true });

    child.on("error", (error) => {
      signal?.removeEventListener("abort", onAbort);
      reject(
        new QuranAlignerError(
          "FFMPEG_UNAVAILABLE",
          error && typeof error === "object" && "code" in error && error.code === "ENOENT"
            ? `FFmpeg est introuvable (${ffmpegPath}). Relancez npm run build pour installer le binaire local, ou définissez QAA_FFMPEG_PATH vers ffmpeg.exe.`
            : `FFmpeg n'a pas pu être lancé (${ffmpegPath}) : ${error.message}`,
          { recoverable: true, cause: error, details: { ffmpegPath } }
        )
      );
    });

    child.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      if (signal?.aborted) {
        reject(new QuranAlignerError("ANALYSIS_CANCELLED", "Analyse annulée.", { recoverable: true }));
        return;
      }
      if (code !== 0) {
        reject(
          new QuranAlignerError(
            "AUDIO_DECODE_FAILED",
            Buffer.concat(stderr).toString("utf8") || `FFmpeg a retourné ${code}.`,
            { recoverable: true }
          )
        );
        return;
      }
      const bytes = Buffer.concat(stdout);
      if (bytes.length % 4 !== 0) {
        reject(new QuranAlignerError("AUDIO_DECODE_FAILED", "Sortie PCM invalide."));
        return;
      }
      const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      resolve(new Float32Array(arrayBuffer));
    });

    child.stdin.on("error", () => undefined);
    child.stdin.end(input);
  });
}

export interface BoundaryTrimResult {
  samples: Float32Array;
  applied: boolean;
  startSeconds: number;
  endSeconds: number;
  originalDurationSeconds: number;
  analyzedDurationSeconds: number;
  thresholdRms: number;
}

function percentile(values: number[], ratio: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio)));
  return sorted[index] ?? 0;
}

/**
 * Coupe uniquement le silence/bruit stable placé avant la première parole et
 * après la dernière parole. Les pauses internes sont conservées.
 */
export function trimBoundarySilence(
  input: Float32Array,
  options: {
    sampleRate?: number;
    paddingMs?: number;
    frameMs?: number;
    noisePercentile?: number;
    marginDb?: number;
    minimumRms?: number;
  } = {}
): BoundaryTrimResult {
  const sampleRate = options.sampleRate ?? 16_000;
  const originalDurationSeconds = input.length / sampleRate;
  const frameSamples = Math.max(80, Math.round(sampleRate * ((options.frameMs ?? 20) / 1000)));
  if (input.length < frameSamples * 3) {
    return {
      samples: input,
      applied: false,
      startSeconds: 0,
      endSeconds: 0,
      originalDurationSeconds,
      analyzedDurationSeconds: originalDurationSeconds,
      thresholdRms: 0
    };
  }

  const rmsValues: number[] = [];
  for (let start = 0; start < input.length; start += frameSamples) {
    const end = Math.min(input.length, start + frameSamples);
    let sum = 0;
    for (let index = start; index < end; index += 1) {
      const sample = input[index] ?? 0;
      sum += sample * sample;
    }
    rmsValues.push(Math.sqrt(sum / Math.max(1, end - start)));
  }

  const noiseFloor = percentile(rmsValues, options.noisePercentile ?? 0.18);
  const thresholdRms = Math.max(
    options.minimumRms ?? 0.0012,
    noiseFloor * (10 ** ((options.marginDb ?? 8) / 20))
  );
  const active = rmsValues.map((rms) => rms >= thresholdRms);

  // Exige deux trames proches pour éviter qu'un clic isolé soit pris pour la parole.
  const speechFrames = active.map((value, index) => value && (
    active[index - 1] || active[index + 1] || active[index + 2]
  ));
  const firstFrame = speechFrames.findIndex(Boolean);
  let lastFrame = -1;
  for (let index = speechFrames.length - 1; index >= 0; index -= 1) {
    if (speechFrames[index]) {
      lastFrame = index;
      break;
    }
  }

  if (firstFrame < 0 || lastFrame < firstFrame) {
    return {
      samples: input,
      applied: false,
      startSeconds: 0,
      endSeconds: 0,
      originalDurationSeconds,
      analyzedDurationSeconds: originalDurationSeconds,
      thresholdRms
    };
  }

  const paddingSamples = Math.round(sampleRate * ((options.paddingMs ?? 160) / 1000));
  const startSample = Math.max(0, firstFrame * frameSamples - paddingSamples);
  const endSample = Math.min(input.length, (lastFrame + 1) * frameSamples + paddingSamples);
  const trimmedStart = startSample / sampleRate;
  const trimmedEnd = Math.max(0, (input.length - endSample) / sampleRate);
  const applied = startSample >= frameSamples || input.length - endSample >= frameSamples;
  const samples = applied ? input.slice(startSample, endSample) : input;

  return {
    samples,
    applied,
    startSeconds: trimmedStart,
    endSeconds: trimmedEnd,
    originalDurationSeconds,
    analyzedDurationSeconds: samples.length / sampleRate,
    thresholdRms
  };
}
