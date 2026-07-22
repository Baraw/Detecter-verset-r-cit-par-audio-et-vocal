import type { SpecialLabel } from "@quran-aligner/shared";

export interface SpecialPhraseMatch {
  label: SpecialLabel;
  confidence: number;
  normalizedTranscript: string;
}

const PATTERNS: Array<{ label: SpecialLabel; phrases: string[]; maximumSeconds: number }> = [
  { label: "takbir", phrases: ["allahu akbar", "allaahu akbar", "allahu akbaru", "allah akbar"], maximumSeconds: 7 },
  { label: "amin", phrases: ["aamiin", "amiin", "aamiina", "amin"], maximumSeconds: 6 },
  {
    label: "sami-allahu-liman-hamidah",
    phrases: ["samia allahu liman hamidah", "samiallahu liman hamidah", "samia llahu liman hamidah"],
    maximumSeconds: 10
  },
  {
    label: "rabbana-lakal-hamd",
    phrases: ["rabbana wa laka alhamd", "rabbana lakal hamd", "rabbanaa walaka alhamdu"],
    maximumSeconds: 10
  },
  {
    label: "salam",
    phrases: ["assalamu alaykum wa rahmatullah", "assalaamu alaykum warahmatullahi", "salamun alaykum"],
    maximumSeconds: 12
  },
  {
    label: "istiadhah",
    phrases: ["audhu billahi minash shaytanir rajim", "audu billahi minashaytani rajim", "audu billahi"],
    maximumSeconds: 14
  },
  {
    label: "basmala",
    phrases: ["bismi allahi arrahmani arrahiim", "bismillahir rahmanir rahim", "bismi allahi"],
    maximumSeconds: 14
  },
  {
    label: "dhikr",
    phrases: ["subhana rabbiyal adhim", "subhana rabbiyal ala", "subhanallah", "alhamdulillah"],
    maximumSeconds: 15
  }
];

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[ḥḫkh]/g, "h")
    .replace(/[ʿ‘’'`]/g, "")
    .replace(/aa+/g, "a")
    .replace(/ii+/g, "i")
    .replace(/uu+/g, "u")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function levenshtein(a: string, b: string): number {
  if (!a.length) return b.length;
  if (!b.length) return a.length;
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

function similarity(a: string, b: string): number {
  const left = normalize(a);
  const right = normalize(b);
  if (!left || !right) return 0;
  if (left.includes(right) || right.includes(left)) {
    return Math.min(left.length, right.length) / Math.max(left.length, right.length) * 0.18 + 0.82;
  }
  return 1 - levenshtein(left, right) / Math.max(left.length, right.length);
}

export function detectSpecialPhrase(
  transcript: string | undefined,
  durationSeconds: number,
  quranScore = 0
): SpecialPhraseMatch | null {
  if (!transcript?.trim()) return null;
  const normalizedTranscript = normalize(transcript);
  if (!normalizedTranscript || normalizedTranscript.split(" ").length > 18) return null;

  let best: SpecialPhraseMatch | null = null;
  for (const pattern of PATTERNS) {
    if (durationSeconds > pattern.maximumSeconds) continue;
    for (const phrase of pattern.phrases) {
      const confidence = similarity(normalizedTranscript, phrase);
      if (!best || confidence > best.confidence) {
        best = { label: pattern.label, confidence, normalizedTranscript };
      }
    }
  }

  if (!best || best.confidence < 0.68) return null;
  // Une très forte correspondance coranique garde la priorité, sauf pour une
  // formule spéciale quasiment exacte.
  if (quranScore >= 0.9 && best.confidence < 0.91) return null;
  return best;
}
