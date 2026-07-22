import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile } from "@ffmpeg/util";
import { QuranAlignerError, type AnalysisProgress } from "@quran-aligner/shared";
import type { DecodedAudio } from "./native-decode.js";

let ffmpegPromise: Promise<FFmpeg> | null = null;

async function getFfmpeg(baseUrl: string): Promise<FFmpeg> {
  if (ffmpegPromise) return ffmpegPromise;
  ffmpegPromise = (async () => {
    const ffmpeg = new FFmpeg();
    const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
    await ffmpeg.load({
      coreURL: `${base}ffmpeg-core.js`,
      wasmURL: `${base}ffmpeg-core.wasm`
    });
    return ffmpeg;
  })();
  return ffmpegPromise;
}

export async function decodeWithFfmpeg(
  file: File,
  baseUrl: string,
  onProgress?: (progress: AnalysisProgress) => void
): Promise<DecodedAudio> {
  try {
    onProgress?.({
      phase: "decoding-audio",
      percent: 5,
      message: "Chargement du décodeur audio de secours."
    });
    const ffmpeg = await getFfmpeg(baseUrl);
    const extension = file.name.includes(".") ? file.name.split(".").pop() : "input";
    const inputName = `input.${extension}`;
    const outputName = "output.f32";
    await ffmpeg.writeFile(inputName, await fetchFile(file));
    onProgress?.({
      phase: "decoding-audio",
      percent: 10,
      message: "Conversion FFmpeg en PCM 16 kHz mono."
    });
    const code = await ffmpeg.exec([
      "-i", inputName,
      "-vn",
      "-ac", "1",
      "-ar", "16000",
      "-f", "f32le",
      outputName
    ]);
    if (code !== 0) throw new Error(`FFmpeg a retourné ${code}.`);
    const data = await ffmpeg.readFile(outputName);
    await ffmpeg.deleteFile(inputName).catch(() => undefined);
    await ffmpeg.deleteFile(outputName).catch(() => undefined);

    if (typeof data === "string") throw new Error("Sortie FFmpeg inattendue.");
    const bytes = data as Uint8Array;
    const aligned = bytes.byteOffset % 4 === 0
      ? bytes
      : bytes.slice();
    const samples = new Float32Array(
      aligned.buffer.slice(aligned.byteOffset, aligned.byteOffset + aligned.byteLength)
    );
    return { samples: samples.slice(), originalSampleRate: 16_000, decoder: "ffmpeg" };
  } catch (error) {
    throw new QuranAlignerError(
      "UNSUPPORTED_CODEC",
      "Le fichier n’a pas pu être décodé, même avec le décodeur de secours.",
      { recoverable: true, cause: error }
    );
  }
}
