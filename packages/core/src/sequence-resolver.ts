import {
  clamp,
  type AlignmentSegment,
  type AyahCandidate,
  type AyahGroupSegment,
  type AyahReference,
  type AyahSegment,
  type ConfidenceLevel,
  type ResolvedAnalyzeOptions,
  type SpecialLabel,
  type UnmatchedSegment
} from "@quran-aligner/shared";
import { QuranIndex } from "./quran-index.js";

interface EpisodeEntry {
  segment: AyahSegment | AyahGroupSegment;
  originalIndex: number;
}

interface Episode {
  id: string;
  entries: EpisodeEntry[];
  startIndex: number;
  endIndex: number;
}

interface CandidateScore {
  ref: AyahReference;
  rawConfidence: number;
  calibratedConfidence: number;
  rank: number;
}

interface BeamState {
  ref: AyahReference | null;
  score: number;
  path: Array<AyahReference | null>;
}

export interface SequenceResolutionDiagnostics {
  episodeCount: number;
  surahLockCount: number;
  unresolvedCount: number;
  /** Candidats acoustiques hors sourate empêchés d'apparaître dans la chronologie finale. */
  blockedSurahChangeCount: number;
}

export interface SequenceResolutionResult {
  segments: AlignmentSegment[];
  diagnostics: SequenceResolutionDiagnostics;
}

const HARD_BREAK_LABELS = new Set<SpecialLabel>([
  "takbir",
  "amin",
  "sami-allahu-liman-hamidah",
  "rabbana-lakal-hamd",
  "salam",
  "istiadhah",
  "basmala",
  "dhikr",
  "dua",
  "speech"
]);

function isAyahLike(segment: AlignmentSegment): segment is AyahSegment | AyahGroupSegment {
  return segment.type === "ayah" || segment.type === "ayah-group";
}

function firstRef(segment: AyahSegment | AyahGroupSegment): AyahReference {
  return segment.type === "ayah" ? { surah: segment.surah, ayah: segment.ayah } : segment.ayahs[0]!;
}

function lastRef(segment: AyahSegment | AyahGroupSegment): AyahReference {
  return segment.type === "ayah" ? { surah: segment.surah, ayah: segment.ayah } : segment.ayahs.at(-1)!;
}

function key(ref: AyahReference): string {
  return `${ref.surah}:${ref.ayah}`;
}

function confidenceLevel(confidence: number, options: ResolvedAnalyzeOptions): ConfidenceLevel {
  if (confidence >= options.confidence.high) return "high";
  if (confidence >= options.confidence.medium) return "medium";
  if (confidence >= options.confidence.rescueMinimum) return "low";
  return "rejected";
}

function rawCandidates(segment: AyahSegment | AyahGroupSegment, quran: QuranIndex): AyahCandidate[] {
  const own: AyahCandidate[] = segment.type === "ayah"
    ? [{ surah: segment.surah, ayah: segment.ayah, confidence: segment.confidence }]
    : segment.ayahs.map((ref) => ({ ...ref, confidence: segment.confidence }));
  const byRef = new Map<string, AyahCandidate>();
  for (const candidate of [...own, ...(segment.candidates ?? [])]) {
    if (!quran.has(candidate.surah, candidate.ayah)) continue;
    const current = byRef.get(key(candidate));
    if (!current || candidate.confidence > current.confidence) byRef.set(key(candidate), candidate);
  }
  return [...byRef.values()].sort((a, b) => b.confidence - a.confidence);
}

/**
 * Un score de 1 n’est pas une certitude lorsque plusieurs candidats valent 1.
 * La marge au second candidat et le rang calibrent donc l’émission acoustique.
 */
function calibratedCandidates(
  segment: AyahSegment | AyahGroupSegment,
  quran: QuranIndex,
  options: ResolvedAnalyzeOptions,
  lockedSurah?: number
): CandidateScore[] {
  const candidates = rawCandidates(segment, quran);
  if (!candidates.length) return [];
  const top = candidates[0]?.confidence ?? 0;
  const second = candidates[1]?.confidence ?? 0;
  const margin = Math.max(0, top - second);
  const marginFactor = candidates.length === 1
    ? 1
    : clamp(margin / Math.max(0.001, options.sequence.ambiguousCandidateMargin), 0.12, 1);

  return candidates
    .filter((candidate) => lockedSurah == null || candidate.surah === lockedSurah)
    .slice(0, options.sequence.topKCandidates)
    .map((candidate, rank) => {
      const acoustic = candidate.rawTextScore ?? candidate.acousticScore ?? candidate.confidence;
      const rankFactor = Math.max(0.58, 1 - rank * 0.08);
      const calibrated = clamp(acoustic * (0.30 + 0.70 * marginFactor) * rankFactor, 0.01, 0.995);
      return {
        ref: { surah: candidate.surah, ayah: candidate.ayah },
        rawConfidence: candidate.confidence,
        calibratedConfidence: calibrated,
        rank
      };
    });
}

function supportsFatihaStart(segment: AyahSegment | AyahGroupSegment, quran: QuranIndex, options: ResolvedAnalyzeOptions): boolean {
  return rawCandidates(segment, quran)
    .some((candidate) => candidate.surah === 1 && candidate.ayah <= 2 && candidate.confidence >= options.confidence.medium);
}

function supportsFatihaCompletion(segment: AyahSegment | AyahGroupSegment, quran: QuranIndex, options: ResolvedAnalyzeOptions): boolean {
  if (segment.type === "ayah-group" && segment.ayahs.some((ref) => ref.surah === 1 && ref.ayah === 7)) return true;
  if (segment.type === "ayah" && segment.surah === 1 && segment.ayah === 7) return true;
  return rawCandidates(segment, quran)
    .some((candidate) => candidate.surah === 1 && candidate.ayah === 7 && candidate.confidence >= options.confidence.medium);
}

function strongestSurah(segment: AyahSegment | AyahGroupSegment, quran: QuranIndex, options: ResolvedAnalyzeOptions): number | null {
  return calibratedCandidates(segment, quran, options)[0]?.ref.surah ?? null;
}

function buildEpisodes(
  segments: AlignmentSegment[],
  options: ResolvedAnalyzeOptions,
  quran: QuranIndex
): Episode[] {
  const episodes: Episode[] = [];
  let entries: EpisodeEntry[] = [];
  let startIndex = -1;
  let episodeNumber = 1;
  let previousAyah: AyahSegment | AyahGroupSegment | null = null;

  const flush = (endIndex: number) => {
    if (!entries.length) return;
    episodes.push({
      id: `episode_${String(episodeNumber).padStart(4, "0")}`,
      entries,
      startIndex,
      endIndex
    });
    episodeNumber += 1;
    entries = [];
    startIndex = -1;
    previousAyah = null;
  };

  segments.forEach((segment, index) => {
    if (segment.type === "special" && HARD_BREAK_LABELS.has(segment.label)) {
      flush(index - 1);
      return;
    }
    if (segment.type === "unmatched" && segment.reason === "silence") {
      flush(index - 1);
      return;
    }
    if (!isAyahLike(segment)) return;

    const fatihaStart = options.sequence.allowFatihaEpisodeBoundary && supportsFatihaStart(segment, quran, options);
    const nextAyahLike = segments.slice(index + 1).find(isAyahLike);
    const fatihaStartConfirmed = fatihaStart && Boolean(
      nextAyahLike && rawCandidates(nextAyahLike, quran)
        .some((candidate) => candidate.surah === 1 && candidate.ayah <= 4 && candidate.confidence >= options.confidence.medium)
    );
    const previousCompletedFatiha = previousAyah && options.sequence.allowFatihaEpisodeBoundary
      ? supportsFatihaCompletion(previousAyah, quran, options)
      : false;
    const currentSurah = strongestSurah(segment, quran, options);
    const startsAfterFatiha = previousCompletedFatiha && currentSurah != null && currentSurah !== 1;
    const startsNewFatiha = fatihaStartConfirmed && previousAyah != null && strongestSurah(previousAyah, quran, options) !== 1;

    if (entries.length && startsNewFatiha) {
      const previousEntry = entries.at(-1);
      const previousAlsoLooksLikeFatiha = previousEntry
        ? rawCandidates(previousEntry.segment, quran).some((candidate) => candidate.surah === 1 && candidate.ayah <= 3 && candidate.confidence >= options.confidence.medium)
        : false;
      if (previousEntry && previousAlsoLooksLikeFatiha) {
        entries.pop();
        flush(previousEntry.originalIndex - 1);
        startIndex = previousEntry.originalIndex;
        entries.push(previousEntry);
        previousAyah = previousEntry.segment;
      } else {
        flush(index - 1);
      }
    } else if (entries.length && startsAfterFatiha) {
      flush(index - 1);
    }
    if (!entries.length) startIndex = index;
    entries.push({ segment, originalIndex: index });
    previousAyah = segment;
  });
  flush(segments.length - 1);
  return episodes;
}

function allowedSurahs(options: ResolvedAnalyzeOptions): Set<number> | null {
  if (options.searchMode === "single-surah" && options.surah) return new Set([options.surah]);
  if (options.searchMode === "restricted-surahs" || options.searchMode === "known-sequence") {
    return options.surahs.length ? new Set(options.surahs) : null;
  }
  if (options.searchMode === "restricted-ranges") {
    return options.ranges.length ? new Set(options.ranges.map((range) => range.surah)) : null;
  }
  return null;
}

function chooseLockedSurah(
  episode: Episode,
  options: ResolvedAnalyzeOptions,
  quran: QuranIndex
): number | null {
  if (options.searchMode === "single-surah" && options.surah) return options.surah;
  const allowed = allowedSurahs(options);
  const scoreBySurah = new Map<number, number>();
  const confirmations = new Map<number, number>();
  const directCounts = new Map<number, number>();
  const directScores = new Map<number, number>();
  const longestDirectStreak = new Map<number, number>();
  let activeDirectSurah: number | null = null;
  let activeDirectStreak = 0;
  const considered = episode.entries.slice(0, Math.max(options.sequence.episodeConsensusSegments, episode.entries.length));

  for (const { segment } of considered) {
    const directSurah = firstRef(segment).surah;
    directCounts.set(directSurah, (directCounts.get(directSurah) ?? 0) + 1);
    directScores.set(directSurah, (directScores.get(directSurah) ?? 0) + segment.confidence);
    if (activeDirectSurah === directSurah) activeDirectStreak += 1;
    else { activeDirectSurah = directSurah; activeDirectStreak = 1; }
    longestDirectStreak.set(directSurah, Math.max(longestDirectStreak.get(directSurah) ?? 0, activeDirectStreak));
    const candidates = calibratedCandidates(segment, quran, options);
    const bestBySurah = new Map<number, number>();
    for (const candidate of candidates) {
      if (allowed && !allowed.has(candidate.ref.surah)) continue;
      bestBySurah.set(candidate.ref.surah, Math.max(bestBySurah.get(candidate.ref.surah) ?? 0, candidate.calibratedConfidence));
    }
    for (const [surah, confidence] of bestBySurah) {
      scoreBySurah.set(surah, (scoreBySurah.get(surah) ?? 0) + confidence);
      if (confidence >= options.confidence.medium) confirmations.set(surah, (confirmations.get(surah) ?? 0) + 1);
    }
  }

  const ranked = [...scoreBySurah.entries()]
    .map(([surah, score]) => {
      const count = confirmations.get(surah) ?? 0;
      const directCount = directCounts.get(surah) ?? 0;
      const directStreak = longestDirectStreak.get(surah) ?? 0;
      return {
        surah,
        score,
        confirmations: count,
        weightedScore: score + count * 0.42 + directCount * 0.20 + directStreak * 0.34
      };
    })
    .sort((a, b) => b.weightedScore - a.weightedScore);
  const best = ranked[0];
  if (!best) return null;
  const second = ranked[1];
  // Une sourate présente dans presque toutes les fenêtres doit gagner sur des
  // premiers candidats isolés légèrement plus élevés.
  const averageSupport = best.score / Math.max(1, best.confirmations);
  const margin = second ? (best.weightedScore - second.weightedScore) / Math.max(1, considered.length) : best.weightedScore;
  const enoughConfirmations = best.confirmations >= Math.min(options.sequence.minimumSurahConfirmations, considered.length);
  const oneStrongSegment = considered.length === 1 && averageSupport >= options.confidence.high && margin >= options.sequence.episodeConsensusMargin;
  const strongestDirect = [...directCounts.entries()]
    .map(([surah, count]) => ({
      surah,
      count,
      streak: longestDirectStreak.get(surah) ?? 0,
      average: (directScores.get(surah) ?? 0) / Math.max(1, count)
    }))
    .sort((a, b) => b.streak - a.streak || b.count - a.count || b.average - a.average)[0];
  if (
    strongestDirect &&
    strongestDirect.streak >= options.sequence.minimumSurahConfirmations &&
    strongestDirect.average >= options.confidence.medium &&
    (!allowed || allowed.has(strongestDirect.surah))
  ) return strongestDirect.surah;
  if (
    averageSupport < options.sequence.episodeMinimumSupport ||
    (!enoughConfirmations && !oneStrongSegment) ||
    (second && margin < options.sequence.episodeConsensusMargin && best.confirmations <= (second.confirmations ?? 0))
  ) return null;
  return best.surah;
}

function transitionScore(previous: AyahReference, next: AyahReference, options: ResolvedAnalyzeOptions): number {
  const cfg = options.sequence;
  if (previous.surah !== next.surah) return Number.NEGATIVE_INFINITY;
  const delta = next.ayah - previous.ayah;
  if (delta === 0) return cfg.sameAyahBonus;
  if (delta === 1) return cfg.nextAyahBonus;
  if (delta > 1 && delta <= cfg.maxSequentialGap) return cfg.smallForwardBonus - (delta - 2) * 0.08;
  if (delta < 0 && options.allowBacktracking && Math.abs(delta) <= cfg.localSearchRadius) {
    return -cfg.previousAyahPenalty * Math.abs(delta);
  }
  return -cfg.distantJumpPenalty * Math.min(3, Math.max(1, Math.abs(delta) / Math.max(1, cfg.maxSequentialGap)));
}

function resolveEpisodePath(
  episode: Episode,
  lockedSurah: number,
  options: ResolvedAnalyzeOptions,
  quran: QuranIndex
): Array<AyahReference | null> {
  const unresolvedPenalty = -0.48;
  let beam: BeamState[] = [{ ref: null, score: 0, path: [] }];

  for (const { segment } of episode.entries) {
    const candidates = calibratedCandidates(segment, quran, options, lockedSurah);
    const nextStates: BeamState[] = [];
    for (const state of beam) {
      // Une sortie ambiguë peut rester non résolue. Cela est préférable à une
      // fausse sourate ou à un saut lointain forcé.
      nextStates.push({ ref: state.ref, score: state.score + unresolvedPenalty, path: [...state.path, null] });
      for (const candidate of candidates) {
        const transition = state.ref == null ? 0 : transitionScore(state.ref, candidate.ref, options);
        if (!Number.isFinite(transition)) continue;
        nextStates.push({
          ref: candidate.ref,
          score: state.score + Math.log(candidate.calibratedConfidence) + options.sequence.continuityWeight * transition,
          path: [...state.path, candidate.ref]
        });
      }
    }
    beam = nextStates.sort((a, b) => b.score - a.score).slice(0, Math.max(12, options.sequence.topKCandidates * 4));
  }
  return beam[0]?.path ?? episode.entries.map(() => null);
}

function possibleAyahs(path: Array<AyahReference | null>, index: number, quran: QuranIndex, lockedSurah: number): number[] {
  const previous = [...path.slice(0, index)].reverse().find((ref): ref is AyahReference => Boolean(ref));
  const next = path.slice(index + 1).find((ref): ref is AyahReference => Boolean(ref));
  const values = new Set<number>();
  if (previous) {
    values.add(previous.ayah);
    values.add(previous.ayah + 1);
    values.add(previous.ayah + 2);
  }
  if (next) {
    values.add(next.ayah);
    values.add(next.ayah - 1);
  }
  return [...values].filter((ayah) => quran.has(lockedSurah, ayah)).sort((a, b) => a - b);
}

function originalPrediction(segment: AyahSegment | AyahGroupSegment): AyahCandidate {
  const ref = firstRef(segment);
  return { ...ref, confidence: segment.confidence };
}

function unresolvedSegment(
  segment: AyahSegment | AyahGroupSegment,
  episodeId: string,
  lockedSurah: number,
  possible: number[],
  options: ResolvedAnalyzeOptions
): UnmatchedSegment {
  return {
    id: segment.id,
    episodeId,
    lockedSurah,
    type: "unmatched",
    start: segment.start,
    end: segment.end,
    reason: "continuous-surah-unresolved",
    candidates: segment.candidates,
    surahContext: lockedSurah,
    possibleAyahs: possible,
    rawPrediction: options.sequence.preserveRawPredictions ? originalPrediction(segment) : undefined,
    resolutionReason: `La sourate ${lockedSurah} reste verrouillée : le candidat acoustique hors contexte n’a pas été publié.`
  };
}

function applyEpisodeResolution(
  resolved: AlignmentSegment[],
  episode: Episode,
  lockedSurah: number,
  path: Array<AyahReference | null>,
  options: ResolvedAnalyzeOptions,
  quran: QuranIndex
): { unresolvedCount: number; blockedSurahChangeCount: number } {
  let unresolvedCount = 0;
  let blockedSurahChangeCount = 0;
  episode.entries.forEach(({ segment, originalIndex }, pathIndex) => {
    const strongestRaw = rawCandidates(segment, quran)[0];
    if (strongestRaw && strongestRaw.surah !== lockedSurah) blockedSurahChangeCount += 1;
    const selected = path[pathIndex] ?? null;
    if (!selected) {
      unresolvedCount += 1;
      if (options.sequence.unresolvedWithinLockedSurah) {
        resolved[originalIndex] = unresolvedSegment(
          segment,
          episode.id,
          lockedSurah,
          possibleAyahs(path, pathIndex, quran, lockedSurah),
          options
        );
      }
      return;
    }

    const candidate = rawCandidates(segment, quran).find((item) => item.surah === selected.surah && item.ayah === selected.ayah);
    const calibrated = calibratedCandidates(segment, quran, options, lockedSurah)
      .find((item) => item.ref.ayah === selected.ayah)?.calibratedConfidence;
    const confidence = clamp(calibrated ?? candidate?.confidence ?? Math.min(segment.confidence, 0.74));
    const sameRaw = segment.type === "ayah" && segment.surah === selected.surah && segment.ayah === selected.ayah;
    const previous = path[pathIndex - 1];

    if (segment.type === "ayah-group" && segment.ayahs.every((ref) => ref.surah === lockedSurah) && segment.ayahs.some((ref) => ref.ayah === selected.ayah)) {
      resolved[originalIndex] = {
        ...segment,
        episodeId: episode.id,
        lockedSurah,
        confidence: Math.min(segment.confidence, confidence),
        confidenceLevel: confidenceLevel(Math.min(segment.confidence, confidence), options)
      };
      return;
    }

    resolved[originalIndex] = {
      ...(segment.type === "ayah" ? segment : {
        id: segment.id,
        start: segment.start,
        end: segment.end,
        boundaryStatus: "estimated" as const,
        candidates: segment.candidates
      }),
      episodeId: episode.id,
      lockedSurah,
      type: "ayah",
      surah: selected.surah,
      ayah: selected.ayah,
      confidence,
      confidenceLevel: confidenceLevel(confidence, options),
      source: sameRaw ? segment.source : (segment.source === "rescued" ? "rescued" : "inferred"),
      boundaryStatus: "estimated",
      rawPrediction: !sameRaw && options.sequence.preserveRawPredictions ? originalPrediction(segment) : segment.type === "ayah" ? segment.rawPrediction : undefined,
      resolutionReason: sameRaw
        ? segment.type === "ayah" ? segment.resolutionReason : undefined
        : `Sourate ${lockedSurah} verrouillée pour ${episode.id} : résolution locale préférée au candidat acoustique hors contexte.`,
      transitionReason: previous && previous.surah === selected.surah && previous.ayah === selected.ayah ? "repeat" : "continuation"
    } satisfies AyahSegment;
  });

  // Les segments non reconnus déjà présents dans l’épisode héritent du contexte
  // de sourate, sans être transformés arbitrairement en versets.
  for (let index = episode.startIndex; index <= episode.endIndex; index += 1) {
    const segment = resolved[index];
    if (segment?.type !== "unmatched" || segment.reason === "silence") continue;
    resolved[index] = {
      ...segment,
      episodeId: episode.id,
      lockedSurah,
      surahContext: lockedSurah,
      resolutionReason: segment.resolutionReason ?? `Portion non résolue conservée dans la sourate ${lockedSurah}.`
    };
  }
  return { unresolvedCount, blockedSurahChangeCount };
}

function rejectEpisodeWithoutConsensus(
  resolved: AlignmentSegment[],
  episode: Episode,
  options: ResolvedAnalyzeOptions
): number {
  let count = 0;
  for (const { segment, originalIndex } of episode.entries) {
    count += 1;
    resolved[originalIndex] = {
      id: segment.id,
      episodeId: episode.id,
      type: "unmatched",
      start: segment.start,
      end: segment.end,
      reason: "conflicting-candidates",
      candidates: segment.candidates,
      rawPrediction: options.sequence.preserveRawPredictions ? originalPrediction(segment) : undefined,
      resolutionReason: "Aucune sourate n’a obtenu un consensus suffisant pour cet épisode ; le candidat brut n’a pas été publié."
    } satisfies UnmatchedSegment;
  }
  return count;
}

export function resolveSequenceDetailed(
  segments: AlignmentSegment[],
  options: ResolvedAnalyzeOptions,
  quran: QuranIndex
): SequenceResolutionResult {
  if (!options.sequence.allowContextualCorrection || options.sequence.strategy === "free") {
    return { segments, diagnostics: { episodeCount: 0, surahLockCount: 0, unresolvedCount: 0, blockedSurahChangeCount: 0 } };
  }
  const resolved = segments.map((segment) => ({ ...segment })) as AlignmentSegment[];
  const episodes = buildEpisodes(resolved, options, quran);
  let surahLockCount = 0;
  let unresolvedCount = 0;
  let blockedSurahChangeCount = 0;

  for (const episode of episodes) {
    const lockedSurah = options.sequence.strictSurahLock ? chooseLockedSurah(episode, options, quran) : null;
    if (lockedSurah == null) {
      if (options.sequence.strictSurahLock) unresolvedCount += rejectEpisodeWithoutConsensus(resolved, episode, options);
      continue;
    }
    surahLockCount += 1;
    const path = resolveEpisodePath(episode, lockedSurah, options, quran);
    const episodeResolution = applyEpisodeResolution(resolved, episode, lockedSurah, path, options, quran);
    unresolvedCount += episodeResolution.unresolvedCount;
    blockedSurahChangeCount += episodeResolution.blockedSurahChangeCount;
  }

  // Correction d’un saut isolé uniquement dans une sourate déjà verrouillée.
  for (let index = 1; index < resolved.length - 1; index += 1) {
    const previous = resolved[index - 1]!;
    const current = resolved[index]!;
    const next = resolved[index + 1]!;
    if (!isAyahLike(previous) || current.type !== "ayah" || !isAyahLike(next)) continue;
    const left = lastRef(previous);
    const right = firstRef(next);
    if (left.surah !== right.surah || right.ayah - left.ayah !== 2) continue;
    if (previous.lockedSurah !== right.surah || next.lockedSurah !== right.surah) continue;
    if (current.surah === left.surah && current.ayah === left.ayah + 1) continue;
    const confidence = clamp(Math.min(previous.confidence, next.confidence) * 0.82, 0, 0.88);
    resolved[index] = {
      ...current,
      episodeId: previous.episodeId,
      lockedSurah: left.surah,
      surah: left.surah,
      ayah: left.ayah + 1,
      confidence,
      confidenceLevel: confidenceLevel(confidence, options),
      source: "inferred",
      rawPrediction: options.sequence.preserveRawPredictions ? originalPrediction(current) : undefined,
      resolutionReason: "Saut isolé corrigé entre deux versets consécutifs dans une sourate verrouillée.",
      transitionReason: "inferred"
    };
  }

  return {
    segments: resolved,
    diagnostics: { episodeCount: episodes.length, surahLockCount, unresolvedCount, blockedSurahChangeCount }
  };
}

export function resolveSequence(
  segments: AlignmentSegment[],
  options: ResolvedAnalyzeOptions,
  quran: QuranIndex
): AlignmentSegment[] {
  return resolveSequenceDetailed(segments, options, quran).segments;
}
