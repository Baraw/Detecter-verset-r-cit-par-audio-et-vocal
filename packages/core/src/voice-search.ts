import type {
  AyahReference,
  QuranVerseRecord,
  VoiceSearchMatch,
  VoiceSearchOptions
} from "@quran-aligner/shared";

const ARABIC_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const QURAN_MARKS = /[\u06DD\u06DE\u06E9\u08D3-\u08FF]/g;
const NON_ARABIC = /[^\u0621-\u063A\u0641-\u064A\s]/g;

export function normalizeArabicForSearch(value: string): string {
  return value
    .normalize("NFKC")
    .replace(ARABIC_DIACRITICS, "")
    .replace(QURAN_MARKS, "")
    .replace(/ـ/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .replace(NON_ARABIC, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(value: string): string[] {
  return normalizeArabicForSearch(value).split(" ").filter(Boolean);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        (current[j - 1] ?? 0) + 1,
        (previous[j] ?? 0) + 1,
        (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    previous = current;
  }
  return previous[b.length] ?? Math.max(a.length, b.length);
}

function similarity(a: string, b: string): number {
  const maxLength = Math.max(a.length, b.length);
  return maxLength ? 1 - levenshtein(a, b) / maxLength : 0;
}

function lcsLength(a: string[], b: string[]): number {
  const previous = new Array<number>(b.length + 1).fill(0);
  for (const tokenA of a) {
    let diagonal = 0;
    for (let j = 1; j <= b.length; j += 1) {
      const previousAtJ = previous[j] ?? 0;
      previous[j] = tokenA === b[j - 1]
        ? diagonal + 1
        : Math.max(previous[j] ?? 0, previous[j - 1] ?? 0);
      diagonal = previousAtJ;
    }
  }
  return previous[b.length] ?? 0;
}

function bestTokenWindow(query: string[], verse: string[]): {
  score: number;
  startWord: number;
  endWord: number;
  matchedTokenCount: number;
} {
  if (!query.length || !verse.length) return { score: 0, startWord: 0, endWord: 0, matchedTokenCount: 0 };
  const minimum = Math.max(1, query.length - 2);
  const maximum = Math.min(verse.length, query.length + 3);
  let best = { score: 0, startWord: 0, endWord: Math.min(verse.length, query.length), matchedTokenCount: 0 };

  for (let length = minimum; length <= maximum; length += 1) {
    for (let start = 0; start + length <= verse.length; start += 1) {
      const window = verse.slice(start, start + length);
      const joinedQuery = query.join(" ");
      const joinedWindow = window.join(" ");
      const edit = similarity(joinedQuery, joinedWindow);
      const lcs = lcsLength(query, window);
      const tokenRecall = lcs / query.length;
      const tokenPrecision = lcs / window.length;
      const exactBonus = joinedWindow.includes(joinedQuery) || joinedQuery.includes(joinedWindow) ? 0.1 : 0;
      const score = Math.min(1, edit * 0.5 + tokenRecall * 0.28 + tokenPrecision * 0.17 + exactBonus);
      if (score > best.score) {
        best = {
          score,
          startWord: start + 1,
          endWord: start + length,
          matchedTokenCount: lcs
        };
      }
    }
  }
  return best;
}

function verseText(record: QuranVerseRecord): string {
  return record.text_clean ?? record.text_uthmani ?? record.text ?? "";
}

function allowedKeySet(options: VoiceSearchOptions): Set<string> | null {
  if (options.allowedRefs?.length) {
    return new Set(options.allowedRefs.map((ref) => `${ref.surah}:${ref.ayah}`));
  }
  return null;
}

export function searchQuranByTranscript(
  transcript: string,
  quran: QuranVerseRecord[],
  options: VoiceSearchOptions = {}
): VoiceSearchMatch[] {
  const normalizedTranscript = normalizeArabicForSearch(transcript);
  const queryTokens = tokens(normalizedTranscript);
  if (!normalizedTranscript || queryTokens.length === 0) return [];

  const allowed = allowedKeySet(options);
  const allowedSurahs = options.surahs?.length ? new Set(options.surahs) : null;
  const resultCount = Math.max(1, Math.min(30, options.resultCount ?? 8));
  const minimumScore = Math.max(0, Math.min(1, options.minimumScore ?? 0.36));
  const matches: VoiceSearchMatch[] = [];

  for (const record of quran) {
    if (allowed && !allowed.has(`${record.surah}:${record.ayah}`)) continue;
    if (allowedSurahs && !allowedSurahs.has(record.surah)) continue;
    const text = verseText(record);
    const normalizedText = normalizeArabicForSearch(text);
    if (!normalizedText) continue;
    const verseTokens = tokens(normalizedText);
    const window = bestTokenWindow(queryTokens, verseTokens);
    const containment = normalizedText.includes(normalizedTranscript) ? 0.12 : 0;
    const score = Math.min(1, window.score + containment);
    if (score < minimumScore) continue;
    matches.push({
      surah: record.surah,
      ayah: record.ayah,
      score,
      text: record.text_uthmani ?? record.text ?? record.text_clean ?? `${record.surah}:${record.ayah}`,
      normalizedText,
      matchedTokenCount: window.matchedTokenCount,
      queryTokenCount: queryTokens.length,
      verseTokenCount: verseTokens.length,
      startWord: window.startWord,
      endWord: window.endWord
    });
  }

  return matches
    .sort((a, b) => b.score - a.score || b.matchedTokenCount - a.matchedTokenCount)
    .slice(0, resultCount);
}

export function refsForLockedSurah(
  hint: { previous?: AyahReference; next?: AyahReference; allowedRefs?: AyahReference[] },
  quran: QuranVerseRecord[],
  radius = 5
): AyahReference[] {
  if (hint.allowedRefs?.length) return hint.allowedRefs;
  const surah = hint.previous?.surah === hint.next?.surah
    ? hint.previous?.surah
    : hint.previous?.surah ?? hint.next?.surah;
  if (!surah) return [];
  const anchor = hint.previous?.ayah ?? hint.next?.ayah ?? 1;
  return quran
    .filter((record) => record.surah === surah && record.ayah >= Math.max(1, anchor - 1) && record.ayah <= anchor + radius)
    .map((record) => ({ surah: record.surah, ayah: record.ayah }));
}

export interface VoiceTranscriptRefinement {
  transcript: string;
  normalizedTranscript: string;
  removedTail: string;
  originalBestScore: number;
  refinedBestScore: number;
}

/**
 * Supprime seulement un court suffixe lorsque ce suffixe dégrade nettement la
 * meilleure correspondance coranique. Cette passe vise les ajouts de fin de
 * phrase produits pendant un silence résiduel, sans transformer Whisper en
 * source de vérité.
 */
export function refineVoiceTranscriptForQuranSearch(
  transcript: string,
  quran: QuranVerseRecord[],
  options: VoiceSearchOptions = {}
): VoiceTranscriptRefinement {
  const original = transcript.replace(/\s+/g, " ").trim();
  const originalTokens = original.split(" ").filter(Boolean);
  const originalMatch = searchQuranByTranscript(original, quran, {
    ...options,
    minimumScore: 0,
    resultCount: 1
  })[0];
  const originalBestScore = originalMatch?.score ?? 0;

  if (originalTokens.length < 4) {
    return {
      transcript: original,
      normalizedTranscript: normalizeArabicForSearch(original),
      removedTail: "",
      originalBestScore,
      refinedBestScore: originalBestScore
    };
  }

  const maximumTailTokens = Math.min(4, Math.max(1, Math.floor(originalTokens.length * 0.35)));
  let selected = original;
  let selectedScore = originalBestScore;
  let removedTail = "";

  for (let removeCount = 1; removeCount <= maximumTailTokens; removeCount += 1) {
    const kept = originalTokens.slice(0, -removeCount);
    if (kept.length < 3) break;
    const candidate = kept.join(" ");
    const match = searchQuranByTranscript(candidate, quran, {
      ...options,
      minimumScore: 0,
      resultCount: 1
    })[0];
    const score = match?.score ?? 0;
    const retentionPenalty = removeCount * 0.008;
    const effectiveScore = score - retentionPenalty;
    const requiredGain = removeCount === 1 ? 0.045 : 0.06;
    if (effectiveScore >= originalBestScore + requiredGain && effectiveScore > selectedScore) {
      selected = candidate;
      selectedScore = effectiveScore;
      removedTail = originalTokens.slice(-removeCount).join(" ");
    }
  }

  return {
    transcript: selected,
    normalizedTranscript: normalizeArabicForSearch(selected),
    removedTail,
    originalBestScore,
    refinedBestScore: selectedScore
  };
}
