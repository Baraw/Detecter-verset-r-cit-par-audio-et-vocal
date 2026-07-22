import type { AyahPosition, QuranVerseRecord } from "@quran-aligner/shared";

function normalizeWord(value: string): string {
  return value
    .toLowerCase()
    .replace(/[ḥḫkh]/g, "h")
    .replace(/[ʿ‘’'`]/g, "")
    .replace(/aa+/g, "a")
    .replace(/ii+/g, "i")
    .replace(/uu+/g, "u")
    .replace(/[^a-z0-9]/g, "");
}

function editDistance(a: string, b: string): number {
  const previous = new Uint16Array(b.length + 1);
  const current = new Uint16Array(b.length + 1);
  for (let index = 0; index <= b.length; index += 1) previous[index] = index;
  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        current[j - 1]! + 1,
        previous[j]! + 1,
        previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    previous.set(current);
  }
  return previous[b.length] ?? Math.max(a.length, b.length);
}

function wordsSimilarity(left: string[], right: string[]): number {
  const a = left.join(" ");
  const b = right.join(" ");
  if (!a || !b) return 0;
  return 1 - editDistance(a, b) / Math.max(a.length, b.length);
}

export function estimateAyahPosition(
  transcript: string | undefined,
  record: QuranVerseRecord | undefined
): AyahPosition | undefined {
  if (!transcript || !record) return undefined;
  const transcriptWords = transcript.split(/\s+/).map(normalizeWord).filter(Boolean);
  const verseWords = (record.phoneme_words?.length
    ? record.phoneme_words
    : (record.phonemes_joined ?? record.phonemes ?? "").split(/\s+/))
    .map(normalizeWord)
    .filter(Boolean);
  if (!transcriptWords.length || !verseWords.length) return undefined;

  const expectedLength = Math.min(verseWords.length, transcriptWords.length);
  const minimumLength = Math.max(1, Math.floor(expectedLength * 0.55));
  const maximumLength = Math.min(verseWords.length, Math.ceil(expectedLength * 1.65));
  let best: { start: number; end: number; score: number } | null = null;

  for (let length = minimumLength; length <= maximumLength; length += 1) {
    for (let start = 0; start + length <= verseWords.length; start += 1) {
      const score = wordsSimilarity(transcriptWords, verseWords.slice(start, start + length));
      if (!best || score > best.score) best = { start, end: start + length, score };
    }
  }
  if (!best || best.score < 0.32) return undefined;

  return {
    startRatio: Math.max(0, Math.min(1, best.start / verseWords.length)),
    endRatio: Math.max(0, Math.min(1, best.end / verseWords.length)),
    matchedWords: best.end - best.start,
    totalWords: verseWords.length,
    transcriptWords: transcriptWords.length
  };
}
