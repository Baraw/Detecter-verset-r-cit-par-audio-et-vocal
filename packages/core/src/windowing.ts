import type { BoundaryPrecision } from "@quran-aligner/shared";
import type { ActivityRegion } from "./activity.js";

export interface WindowProfile {
  windowSeconds: number;
  hopSeconds: number;
  binSeconds: number;
}

export function profileForPrecision(precision: BoundaryPrecision): WindowProfile {
  switch (precision) {
    case "fast":
      return { windowSeconds: 15, hopSeconds: 15, binSeconds: 1 };
    case "precise":
      return { windowSeconds: 10, hopSeconds: 5, binSeconds: 0.25 };
    case "balanced":
    default:
      // 14/10 réduit fortement la redondance par rapport à l'ancien profil 8/4,
      // tout en gardant un chevauchement suffisant pour les frontières.
      return { windowSeconds: 14, hopSeconds: 10, binSeconds: 0.5 };
  }
}

export interface AnalysisWindow {
  index: number;
  start: number;
  end: number;
  regionIndex?: number;
}

export function createWindows(duration: number, profile: WindowProfile): AnalysisWindow[] {
  return createWindowsForRegions([{ start: 0, end: duration }], profile);
}

export function createWindowsForRegions(
  regions: ActivityRegion[],
  profile: WindowProfile
): AnalysisWindow[] {
  const windows: AnalysisWindow[] = [];
  let index = 0;

  regions.forEach((region, regionIndex) => {
    const regionDuration = region.end - region.start;
    if (regionDuration <= 0) return;
    if (regionDuration <= profile.windowSeconds) {
      windows.push({ index, start: region.start, end: region.end, regionIndex });
      index += 1;
      return;
    }

    for (let start = region.start; start < region.end; start += profile.hopSeconds) {
      const end = Math.min(region.end, start + profile.windowSeconds);
      windows.push({ index, start, end, regionIndex });
      index += 1;
      if (end >= region.end) break;
    }
  });

  return windows;
}
