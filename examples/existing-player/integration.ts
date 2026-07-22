import type { AlignmentResult } from "@quran-aligner/shared";

export function connectAlignmentToPlayer(
  audio: HTMLAudioElement,
  result: AlignmentResult,
  highlightAyah: (surah: number, ayah: number) => void,
  highlightGroup: (ayahs: Array<{ surah: number; ayah: number }>) => void
): () => void {
  const listener = () => {
    const active = result.segments.find(
      (segment) => audio.currentTime >= segment.start && audio.currentTime < segment.end
    );
    if (active?.type === "ayah") highlightAyah(active.surah, active.ayah);
    if (active?.type === "ayah-group") highlightGroup(active.ayahs);
  };
  audio.addEventListener("timeupdate", listener);
  return () => audio.removeEventListener("timeupdate", listener);
}
