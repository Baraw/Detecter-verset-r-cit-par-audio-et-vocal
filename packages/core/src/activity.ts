import type { AdaptiveActivityOptions } from "@quran-aligner/shared";

export interface ActivityRegion {
  start: number;
  end: number;
}

export interface ActivityFrame {
  start: number;
  end: number;
  rms: number;
  db: number;
  change: number;
  active: boolean;
}

export interface ActivityDetectionOptions {
  frameSeconds: number;
  threshold: number;
  minimumSilenceSeconds: number;
  paddingSeconds: number;
  mergeGapSeconds: number;
}

export interface ActivityDetectionResult {
  regions: ActivityRegion[];
  frames: ActivityFrame[];
  activeDuration: number;
  skippedDuration: number;
  analyzedFrameCount: number;
  noiseFloorRms: number;
  speechThresholdRms: number;
}

function percentile(values: number[], quantile: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const position = Math.max(0, Math.min(sorted.length - 1, quantile * (sorted.length - 1)));
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower] ?? 0;
  const weight = position - lower;
  return (sorted[lower] ?? 0) * (1 - weight) + (sorted[upper] ?? 0) * weight;
}

function frameMetrics(audio: Float32Array, start: number, end: number): { rms: number; change: number } {
  if (end <= start) return { rms: 0, change: 0 };
  let sumSq = 0;
  let derivative = 0;
  let previous = audio[start] ?? 0;
  for (let index = start; index < end; index += 1) {
    const value = audio[index] ?? 0;
    sumSq += value * value;
    if (index > start) derivative += Math.abs(value - previous);
    previous = value;
  }
  const length = end - start;
  return {
    rms: Math.sqrt(sumSq / length),
    change: derivative / Math.max(1, length - 1)
  };
}

function fillShortRuns(frames: ActivityFrame[], target: boolean, maximumFrames: number): void {
  let index = 0;
  while (index < frames.length) {
    if (frames[index]!.active !== target) {
      index += 1;
      continue;
    }
    let end = index + 1;
    while (end < frames.length && frames[end]!.active === target) end += 1;
    const before = frames[index - 1]?.active;
    const after = frames[end]?.active;
    if (end - index <= maximumFrames && before === !target && after === !target) {
      for (let cursor = index; cursor < end; cursor += 1) frames[cursor]!.active = !target;
    }
    index = end;
  }
}

function regionsFromFrames(
  frames: ActivityFrame[],
  duration: number,
  paddingSeconds: number,
  mergeGapSeconds: number
): ActivityRegion[] {
  const raw: ActivityRegion[] = [];
  let start: number | null = null;
  for (const frame of frames) {
    if (frame.active && start == null) start = frame.start;
    if (!frame.active && start != null) {
      raw.push({ start, end: frame.start });
      start = null;
    }
  }
  if (start != null) raw.push({ start, end: duration });

  const padded = raw.map((region) => ({
    start: Math.max(0, region.start - paddingSeconds),
    end: Math.min(duration, region.end + paddingSeconds)
  }));
  const merged: ActivityRegion[] = [];
  for (const region of padded) {
    const previous = merged.at(-1);
    if (previous && region.start - previous.end <= mergeGapSeconds) {
      previous.end = Math.max(previous.end, region.end);
    } else {
      merged.push({ ...region });
    }
  }
  return merged;
}

/**
 * VAD adaptatif sans modèle externe. Le bruit de fond est estimé depuis le
 * percentile bas du fichier et le seuil est exprimé en dB au-dessus de ce
 * bruit. Une mesure de variation temporelle aide à ne pas confondre un souffle
 * stable avec de la parole.
 */
export function detectAdaptiveActivityRegions(
  audio: Float32Array,
  sampleRate: number,
  options: AdaptiveActivityOptions
): ActivityDetectionResult {
  const duration = audio.length / sampleRate;
  if (duration <= 0) {
    return {
      regions: [], frames: [], activeDuration: 0, skippedDuration: 0,
      analyzedFrameCount: 0, noiseFloorRms: 0, speechThresholdRms: 0
    };
  }

  const frameSeconds = Math.max(0.015, options.frameSeconds);
  const frameSamples = Math.max(1, Math.round(frameSeconds * sampleRate));
  const raw: Array<Omit<ActivityFrame, "active" | "db">> = [];
  for (let startSample = 0; startSample < audio.length; startSample += frameSamples) {
    const endSample = Math.min(audio.length, startSample + frameSamples);
    const metrics = frameMetrics(audio, startSample, endSample);
    raw.push({
      start: startSample / sampleRate,
      end: endSample / sampleRate,
      rms: metrics.rms,
      change: metrics.change
    });
  }

  const rmsValues = raw.map((frame) => frame.rms);
  const changeValues = raw.map((frame) => frame.change);
  const noiseFloorRms = Math.max(options.minimumRms, percentile(rmsValues, options.noisePercentile));
  const dbMultiplier = Math.pow(10, options.marginDb / 20);
  const speechThresholdRms = Math.min(
    options.maximumRmsThreshold,
    Math.max(options.minimumRms * 1.35, noiseFloorRms * dbMultiplier)
  );
  const changeFloor = percentile(changeValues, Math.min(0.45, options.noisePercentile + 0.12));
  const changeThreshold = Math.max(changeFloor * 2.4, 0.00006);
  const lowerRmsGate = Math.max(options.minimumRms, noiseFloorRms * Math.pow(10, Math.max(2.5, options.marginDb * 0.45) / 20));

  const frames: ActivityFrame[] = raw.map((frame) => {
    const activeByEnergy = frame.rms >= speechThresholdRms;
    const activeByChange = options.useSpectralChange && frame.rms >= lowerRmsGate && frame.change >= changeThreshold;
    return {
      ...frame,
      db: 20 * Math.log10(Math.max(frame.rms, 1e-9)),
      active: activeByEnergy || activeByChange
    };
  });

  const minimumSpeechFrames = Math.max(1, Math.ceil(options.minimumSpeechSeconds / frameSeconds));
  const minimumSilenceFrames = Math.max(1, Math.ceil(options.minimumSilenceSeconds / frameSeconds));
  // Supprime les impulsions brèves puis conserve les pauses internes courtes.
  fillShortRuns(frames, true, Math.max(1, minimumSpeechFrames - 1));
  fillShortRuns(frames, false, Math.max(1, minimumSilenceFrames - 1));

  const regions = regionsFromFrames(frames, duration, options.paddingSeconds, options.mergeGapSeconds);
  const activeDuration = regions.reduce((sum, region) => sum + region.end - region.start, 0);
  return {
    regions,
    frames,
    activeDuration,
    skippedDuration: Math.max(0, duration - activeDuration),
    analyzedFrameCount: frames.length,
    noiseFloorRms,
    speechThresholdRms
  };
}

/** Ancienne API conservée pour compatibilité. */
export function detectActivityRegions(
  audio: Float32Array,
  sampleRate: number,
  options: ActivityDetectionOptions
): ActivityDetectionResult {
  return detectAdaptiveActivityRegions(audio, sampleRate, {
    enabled: false,
    frameSeconds: options.frameSeconds,
    noisePercentile: 0.15,
    marginDb: 6,
    minimumRms: Math.max(0.0001, options.threshold),
    maximumRmsThreshold: Math.max(options.threshold, 0.1),
    minimumSpeechSeconds: 0.12,
    minimumSilenceSeconds: options.minimumSilenceSeconds,
    paddingSeconds: options.paddingSeconds,
    mergeGapSeconds: options.mergeGapSeconds,
    useSpectralChange: false
  });
}
