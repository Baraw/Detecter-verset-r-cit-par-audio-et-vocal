export function rms(audio: Float32Array): number {
  if (audio.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < audio.length; i += 1) {
    const value = audio[i] ?? 0;
    sum += value * value;
  }
  return Math.sqrt(sum / audio.length);
}

export function rmsRange(
  audio: Float32Array,
  sampleRate: number,
  startSeconds: number,
  endSeconds: number
): number {
  const start = Math.max(0, Math.floor(startSeconds * sampleRate));
  const end = Math.min(audio.length, Math.ceil(endSeconds * sampleRate));
  return rms(audio.subarray(start, end));
}

export function sliceSeconds(
  audio: Float32Array,
  sampleRate: number,
  startSeconds: number,
  endSeconds: number
): Float32Array {
  const start = Math.max(0, Math.floor(startSeconds * sampleRate));
  const end = Math.min(audio.length, Math.ceil(endSeconds * sampleRate));
  return audio.slice(start, end);
}
