import { describe, expect, it } from "vitest";
import { createWindows, createWindowsForRegions, profileForPrecision } from "../src/windowing.js";

describe("windowing", () => {
  it("covers the end of audio with the optimized balanced profile", () => {
    const windows = createWindows(25, profileForPrecision("balanced"));
    expect(windows[0]).toMatchObject({ start: 0, end: 14 });
    expect(windows.at(-1)?.end).toBe(25);
  });

  it("keeps original timestamps when windows are created from activity regions", () => {
    const windows = createWindowsForRegions(
      [{ start: 30, end: 52 }],
      profileForPrecision("balanced")
    );
    expect(windows[0]).toMatchObject({ start: 30, end: 44 });
    expect(windows.at(-1)?.end).toBe(52);
  });
});
