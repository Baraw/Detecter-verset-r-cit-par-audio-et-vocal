import type { AyahReference, QuranVerseRecord } from "@quran-aligner/shared";

export class QuranIndex {
  private readonly verses = new Map<string, QuranVerseRecord>();
  private readonly counts = new Map<number, number>();

  constructor(records: QuranVerseRecord[]) {
    for (const raw of records) {
      const surah = Number(raw.surah);
      const ayah = Number(raw.ayah);
      if (!Number.isInteger(surah) || !Number.isInteger(ayah)) continue;
      const record = { ...raw, surah, ayah };
      this.verses.set(this.key(surah, ayah), record);
      this.counts.set(surah, Math.max(this.counts.get(surah) ?? 0, ayah));
    }
  }

  key(surah: number, ayah: number): string {
    return `${surah}:${ayah}`;
  }

  has(surah: number, ayah: number): boolean {
    return this.verses.has(this.key(surah, ayah));
  }

  get(surah: number, ayah: number): QuranVerseRecord | undefined {
    return this.verses.get(this.key(surah, ayah));
  }

  ayahCount(surah: number): number {
    return this.counts.get(surah) ?? 0;
  }

  range(surah: number, fromAyah: number, toAyah: number): AyahReference[] {
    const result: AyahReference[] = [];
    const safeEnd = Math.min(toAyah, this.ayahCount(surah) || toAyah);
    for (let ayah = fromAyah; ayah <= safeEnd; ayah += 1) {
      if (this.has(surah, ayah)) result.push({ surah, ayah });
    }
    return result;
  }

  isSequential(previous: AyahReference, next: AyahReference): boolean {
    if (previous.surah === next.surah) return next.ayah === previous.ayah + 1;
    return next.surah === previous.surah + 1 && previous.ayah === this.ayahCount(previous.surah) && next.ayah === 1;
  }
}
