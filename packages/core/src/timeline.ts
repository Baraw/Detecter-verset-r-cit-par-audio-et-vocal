import {
  clamp,
  roundTime,
  type AlignmentSegment,
  type AyahCandidate,
  type AyahGroupSegment,
  type AyahPosition,
  type AyahReference,
  type AyahSegment,
  type ConfidenceLevel,
  type ResolvedAnalyzeOptions,
  type SpecialLabel,
  type SpecialSegment,
  type UnmatchedSegment
} from "@quran-aligner/shared";
import type { AcceptedEvidence } from "./evidence.js";
import { rmsRange } from "./audio-utils.js";
import { QuranIndex } from "./quran-index.js";

interface VoteBucket {
  weight: number;
  weightedConfidence: number;
  refs: AyahReference[];
  specialLabel?: SpecialLabel;
  positions: AyahPosition[];
  candidates: AyahCandidate[];
  transcripts: string[];
  rescuedWeight: number;
}

interface BinDecision {
  start: number;
  end: number;
  signature: string | null;
  refs: AyahReference[];
  specialLabel?: SpecialLabel;
  confidence: number;
  candidates: AyahCandidate[];
  position?: AyahPosition;
  transcript?: string;
  rescued: boolean;
  silence: boolean;
}

function confidenceLevel(value: number, options: ResolvedAnalyzeOptions): ConfidenceLevel {
  if (value >= options.confidence.high) return "high";
  if (value >= options.confidence.medium) return "medium";
  if (value >= options.confidence.rescueMinimum) return "low";
  return "rejected";
}

function edgeWeight(evidence: AcceptedEvidence, binMiddle: number): number {
  const half = Math.max(0.001, (evidence.end - evidence.start) / 2);
  const center = (evidence.start + evidence.end) / 2;
  const relative = Math.min(1, Math.abs(binMiddle - center) / half);
  const passBonus = evidence.pass === "rescue" ? 1.08 : 1;
  return (0.55 + 0.45 * (1 - relative)) * passBonus;
}

function aggregatePosition(positions: AyahPosition[]): AyahPosition | undefined {
  if (!positions.length) return undefined;
  const totalWeight = positions.reduce((sum, item) => sum + Math.max(1, item.matchedWords ?? 1), 0);
  return {
    startRatio: clamp(positions.reduce((sum, item) => sum + item.startRatio * Math.max(1, item.matchedWords ?? 1), 0) / totalWeight),
    endRatio: clamp(positions.reduce((sum, item) => sum + item.endRatio * Math.max(1, item.matchedWords ?? 1), 0) / totalWeight),
    matchedWords: Math.max(...positions.map((item) => item.matchedWords ?? 0)),
    totalWords: Math.max(...positions.map((item) => item.totalWords ?? 0)),
    transcriptWords: Math.max(...positions.map((item) => item.transcriptWords ?? 0))
  };
}

function buildBins(
  audio: Float32Array,
  sampleRate: number,
  duration: number,
  binSeconds: number,
  evidence: AcceptedEvidence[],
  options: ResolvedAnalyzeOptions,
  silenceThresholdRms: number
): BinDecision[] {
  const bins: BinDecision[] = [];
  const count = Math.ceil(duration / binSeconds);

  for (let index = 0; index < count; index += 1) {
    const start = index * binSeconds;
    const end = Math.min(duration, start + binSeconds);
    const middle = (start + end) / 2;
    const votes = new Map<string, VoteBucket>();

    for (const item of evidence) {
      if (!item.accepted || item.end <= start || item.start >= end) continue;
      const overlap = Math.max(0, Math.min(end, item.end) - Math.max(start, item.start));
      if (overlap <= 0) continue;
      const weight = item.score * overlap * edgeWeight(item, middle);
      const current = votes.get(item.signature) ?? {
        weight: 0,
        weightedConfidence: 0,
        refs: item.refs,
        specialLabel: item.specialLabel,
        positions: [],
        candidates: [],
        transcripts: [],
        rescuedWeight: 0
      };
      current.weight += weight;
      current.weightedConfidence += item.score * weight;
      if (item.pass === "rescue") current.rescuedWeight += weight;
      if (item.position) current.positions.push(item.position);
      if (item.candidates?.length) current.candidates.push(...item.candidates);
      if (item.transcript) current.transcripts.push(item.transcript);
      votes.set(item.signature, current);
    }

    const ranked = [...votes.entries()].sort((a, b) => b[1].weight - a[1].weight);
    const top = ranked[0];
    const localRms = rmsRange(audio, sampleRate, start, end);
    const silence = localRms < silenceThresholdRms;

    if (!top) {
      bins.push({ start, end, signature: null, refs: [], confidence: 0, candidates: [], rescued: false, silence });
      continue;
    }

    const confidence = clamp(top[1].weightedConfidence / Math.max(top[1].weight, 1e-9));
    const rankedCandidates = ranked
      .filter(([, value]) => value.refs.length)
      .slice(0, 5)
      .flatMap(([, value]) => value.refs.map((ref) => ({
        ...ref,
        confidence: clamp(value.weightedConfidence / Math.max(value.weight, 1e-9)),
        position: aggregatePosition(value.positions)
      })));
    const candidates = dedupeCandidates([...rankedCandidates, ...top[1].candidates]);
    const acceptanceThreshold = top[1].rescuedWeight > 0
      ? options.confidence.rescueMinimum
      : options.confidence.minimumAccepted;

    bins.push({
      start,
      end,
      signature: confidence >= acceptanceThreshold ? top[0] : null,
      refs: top[1].refs,
      specialLabel: top[1].specialLabel,
      confidence,
      candidates,
      position: aggregatePosition(top[1].positions),
      transcript: top[1].transcripts.at(-1),
      rescued: top[1].rescuedWeight >= top[1].weight * 0.4,
      silence
    });
  }
  return bins;
}

function smoothBins(bins: BinDecision[], maximumShortBins: number): BinDecision[] {
  const result = bins.map((bin) => ({ ...bin, refs: [...bin.refs], candidates: [...bin.candidates] }));
  let start = 0;
  while (start < result.length) {
    let end = start + 1;
    while (end < result.length && result[end]?.signature === result[start]?.signature) end += 1;
    const length = end - start;
    const before = result[start - 1];
    const after = result[end];

    if (
      length <= maximumShortBins &&
      before && after && before.signature && before.signature === after.signature &&
      !result.slice(start, end).some((item) => item.silence || item.specialLabel)
    ) {
      for (let index = start; index < end; index += 1) {
        result[index] = {
          ...result[index]!,
          signature: before.signature,
          refs: [...before.refs],
          confidence: Math.min(before.confidence, after.confidence) * 0.96,
          candidates: dedupeCandidates([...before.candidates, ...after.candidates]),
          position: before.position ?? after.position,
          rescued: before.rescued || after.rescued,
          silence: false
        };
      }
    }
    start = end;
  }
  return result;
}

function binsToSegments(bins: BinDecision[], options: ResolvedAnalyzeOptions): AlignmentSegment[] {
  const segments: AlignmentSegment[] = [];
  let cursor = 0;
  let id = 1;

  while (cursor < bins.length) {
    const first = bins[cursor]!;
    let endIndex = cursor + 1;
    while (
      endIndex < bins.length &&
      bins[endIndex]?.signature === first.signature &&
      bins[endIndex]?.silence === first.silence
    ) endIndex += 1;

    const run = bins.slice(cursor, endIndex);
    const start = roundTime(first.start);
    const end = roundTime(run.at(-1)!.end);
    const confidence = clamp(run.reduce((sum, bin) => sum + bin.confidence, 0) / run.length);
    const segmentId = `seg_${String(id).padStart(4, "0")}`;
    const rescued = run.filter((bin) => bin.rescued).length >= Math.ceil(run.length / 2);
    id += 1;

    if (!first.signature) {
      const transcript = run.map((item) => item.transcript).filter(Boolean).join(" ").trim() || undefined;
      const segment: UnmatchedSegment = {
        id: segmentId,
        type: "unmatched",
        start,
        end,
        reason: first.silence ? "silence" : transcript ? "partial-ayah" : "low-confidence",
        transcript,
        candidates: options.includeCandidates ? dedupeCandidates(run.flatMap((bin) => bin.candidates)) : undefined
      };
      segments.push(segment);
    } else if (first.specialLabel) {
      const segment: SpecialSegment = {
        id: segmentId,
        type: "special",
        label: first.specialLabel,
        start,
        end,
        confidence,
        confidenceLevel: confidenceLevel(confidence, options),
        source: rescued ? "rescued" : "detected",
        transcript: run.map((item) => item.transcript).filter(Boolean).join(" ").trim() || undefined
      };
      segments.push(segment);
    } else if (first.refs.length === 1) {
      const ref = first.refs[0]!;
      const segment: AyahSegment = {
        id: segmentId,
        type: "ayah",
        surah: ref.surah,
        ayah: ref.ayah,
        start,
        end,
        confidence,
        confidenceLevel: confidenceLevel(confidence, options),
        source: rescued ? "rescued" : "detected",
        boundaryStatus: "estimated",
        position: aggregatePosition(run.map((item) => item.position).filter((item): item is AyahPosition => Boolean(item))),
        candidates: options.includeCandidates ? dedupeCandidates(run.flatMap((bin) => bin.candidates)) : undefined
      };
      segments.push(segment);
    } else {
      const segment: AyahGroupSegment = {
        id: segmentId,
        type: "ayah-group",
        ayahs: first.refs.slice(0, options.maxAyahsPerSharedInterval),
        start,
        end,
        confidence,
        confidenceLevel: confidenceLevel(confidence, options),
        source: rescued ? "rescued" : "detected",
        boundaryStatus: "shared",
        candidates: options.includeCandidates ? dedupeCandidates(run.flatMap((bin) => bin.candidates)) : undefined
      };
      segments.push(segment);
    }

    cursor = endIndex;
  }

  return segments.filter((segment) => segment.end > segment.start);
}

function dedupeCandidates(candidates: AyahCandidate[]): AyahCandidate[] {
  const byRef = new Map<string, AyahCandidate>();
  for (const candidate of candidates) {
    const key = `${candidate.surah}:${candidate.ayah}`;
    const current = byRef.get(key);
    if (!current || current.confidence < candidate.confidence) byRef.set(key, candidate);
  }
  return [...byRef.values()].sort((a, b) => b.confidence - a.confidence).slice(0, 8);
}

function segmentSignature(segment: AlignmentSegment): string | null {
  if (segment.type === "ayah") return `${segment.surah}:${segment.ayah}`;
  if (segment.type === "ayah-group") return segment.ayahs.map((ref) => `${ref.surah}:${ref.ayah}`).join("+");
  if (segment.type === "special") return `special:${segment.label}`;
  return null;
}

function mergeRepeatedSegments(segments: AlignmentSegment[], options: ResolvedAnalyzeOptions): AlignmentSegment[] {
  if (options.repetitionMode === "preserve") return segments;
  const output: AlignmentSegment[] = [];

  for (const segment of segments) {
    const previous = output.at(-1);
    const same = previous && segmentSignature(previous) && segmentSignature(previous) === segmentSignature(segment);
    const mergeGap = previous?.type === "ayah" && segment.type === "ayah" ? 4 : 1.5;

    if (same && previous && segment.start - previous.end <= mergeGap) {
      if (options.repetitionMode === "first-only") continue;
      const oldEnd = previous.end;
      previous.end = segment.end;
      if (previous.type === "ayah" && segment.type === "ayah") {
        previous.repeatCount = (previous.repeatCount ?? 1) + 1;
        previous.occurrences = [
          ...(previous.occurrences ?? [{ start: previous.start, end: oldEnd }]),
          { start: segment.start, end: segment.end }
        ];
        previous.confidence = Math.max(previous.confidence, segment.confidence);
        if (previous.position && segment.position) {
          previous.position = {
            ...previous.position,
            startRatio: Math.min(previous.position.startRatio, segment.position.startRatio),
            endRatio: Math.max(previous.position.endRatio, segment.position.endRatio)
          };
        }
      }
      continue;
    }
    output.push({ ...segment });
  }
  return output;
}

function relabelBasmala(segments: AlignmentSegment[], options: ResolvedAnalyzeOptions): AlignmentSegment[] {
  return segments.map((segment, index) => {
    if (segment.type === "ayah" && segment.surah === 1 && segment.ayah === 1 && options.searchMode !== "single-surah") {
      const next = segments.slice(index + 1).find((item) => item.type === "ayah" || item.type === "ayah-group");
      const nextSurah = next?.type === "ayah" ? next.surah : next?.type === "ayah-group" ? next.ayahs[0]?.surah : undefined;
      if (nextSurah && nextSurah !== 1 && segment.end - segment.start <= 15) {
        return {
          id: segment.id,
          type: "special" as const,
          label: "basmala" as const,
          start: segment.start,
          end: segment.end,
          confidence: segment.confidence,
          confidenceLevel: segment.confidenceLevel,
          source: segment.source,
          surahContext: nextSurah
        };
      }
    }
    return segment;
  });
}

export function constructTimeline(params: {
  audio: Float32Array;
  sampleRate: number;
  duration: number;
  binSeconds: number;
  evidence: AcceptedEvidence[];
  options: ResolvedAnalyzeOptions;
  quran: QuranIndex;
  silenceThresholdRms?: number;
}): AlignmentSegment[] {
  const bins = buildBins(
    params.audio,
    params.sampleRate,
    params.duration,
    params.binSeconds,
    params.evidence,
    params.options,
    params.silenceThresholdRms ?? params.options.silenceRmsThreshold
  );
  const smoothed = smoothBins(bins, Math.max(1, Math.round(1.5 / params.binSeconds)));
  const timeline = binsToSegments(smoothed, params.options);
  return relabelBasmala(mergeRepeatedSegments(timeline, params.options), params.options);
}
