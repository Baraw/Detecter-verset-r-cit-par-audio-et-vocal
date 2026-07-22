import { describe, expect, it } from "vitest";
import { detectSpecialPhrase } from "../src/special-phrases.js";

describe("special phrase detector", () => {
  it("detects a standalone takbir", () => {
    expect(detectSpecialPhrase("allaahu akbaru", 2.1, 0.1)).toMatchObject({ label: "takbir" });
  });

  it("does not override a very strong Quran match with a weak fuzzy phrase", () => {
    expect(detectSpecialPhrase("allahu rabbul aalamiin", 5, 0.96)).toBeNull();
  });
});
