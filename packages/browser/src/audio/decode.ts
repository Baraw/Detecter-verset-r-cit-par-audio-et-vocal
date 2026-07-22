import type { AnalysisProgress } from "@quran-aligner/shared";
import { decodeNative, type DecodedAudio } from "./native-decode.js";
import { decodeWithFfmpeg } from "./ffmpeg-decode.js";

export async function decodeAudioFile(
  file: File,
  ffmpegBaseUrl: string,
  onProgress?: (progress: AnalysisProgress) => void
): Promise<DecodedAudio> {
  try {
    return await decodeNative(file, onProgress);
  } catch {
    return await decodeWithFfmpeg(file, ffmpegBaseUrl, onProgress);
  }
}
