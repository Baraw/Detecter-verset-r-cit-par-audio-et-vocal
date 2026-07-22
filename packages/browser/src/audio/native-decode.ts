import { SAMPLE_RATE, QuranAlignerError, type AnalysisProgress } from "@quran-aligner/shared";

export interface DecodedAudio {
  samples: Float32Array;
  originalSampleRate: number;
  decoder: "native" | "ffmpeg";
}

function mixToMono(buffer: AudioBuffer): Float32Array {
  const mono = new Float32Array(buffer.length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < data.length; index += 1) {
      mono[index] = (mono[index] ?? 0) + (data[index] ?? 0) / buffer.numberOfChannels;
    }
  }
  return mono;
}

async function resample(
  samples: Float32Array,
  sourceRate: number,
  targetRate: number
): Promise<Float32Array> {
  if (sourceRate === targetRate) return samples.slice();
  const targetLength = Math.ceil((samples.length * targetRate) / sourceRate);
  const offline = new OfflineAudioContext(1, targetLength, targetRate);
  const buffer = offline.createBuffer(1, samples.length, sourceRate);
  buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0).slice();
}

export async function decodeNative(
  file: File,
  onProgress?: (progress: AnalysisProgress) => void
): Promise<DecodedAudio> {
  const context = new AudioContext();
  try {
    onProgress?.({ phase: "decoding-audio", percent: 5, message: "Décodage natif de l’audio." });
    const arrayBuffer = await file.arrayBuffer();
    const decoded = await context.decodeAudioData(arrayBuffer.slice(0));
    const originalSampleRate = decoded.sampleRate;
    const mono = mixToMono(decoded);
    onProgress?.({ phase: "resampling-audio", percent: 15, message: "Conversion en 16 kHz mono." });
    const samples = await resample(mono, originalSampleRate, SAMPLE_RATE);
    return { samples, originalSampleRate, decoder: "native" };
  } catch (error) {
    throw new QuranAlignerError("AUDIO_DECODE_FAILED", "Le navigateur n’a pas pu décoder cet audio.", {
      recoverable: true,
      cause: error
    });
  } finally {
    await context.close().catch(() => undefined);
  }
}
