import { describe, expect, it } from "vitest";

import { alpha, mix } from "@/lib/color";

/*
 * Expected values are what a browser computes for the same color-mix(), so a
 * tint on the phone is the tint on the website.
 */
describe("mix, as color-mix(in oklab)", () => {
  it("returns either end unchanged at 100% and 0%", () => {
    expect(mix("#7b61ff", 100, "#ffffff")).toBe("#7b61ff");
    expect(mix("#7b61ff", 0, "#ffffff")).toBe("#ffffff");
  });

  it("puts the midpoint of black and white where Oklab does, not RGB", () => {
    // Chrome: color-mix(in oklab, white 50%, black) → rgb(99, 99, 99).
    // Plain RGB averaging would give #808080.
    expect(mix("#ffffff", 50, "#000000")).toBe("#636363");
  });

  it("matches Chrome on the website's own tints", () => {
    // Each expected value is the pixel Chrome paints for the same
    // color-mix(), read back from a canvas.
    expect(mix("#2fc79a", 16, "#ffffff")).toBe("#e4f7ee"); // protein chip
    expect(mix("#af9dff", 16, "#1c1830")).toBe("#302a4d"); // dark violet lip
    expect(mix("#ff9a5c", 12, "#262042")).toBe("#3c2f49"); // dark peach card top
    expect(mix("#7b61ff", 62, "#ffffff")).toBe("#a7a2ff"); // meter gradient start
    expect(mix("#a855c7", 18, "#ffffff")).toBe("#f0e1f6"); // status badge
  });

  it("accepts short hex", () => {
    expect(mix("#fff", 100, "#000")).toBe("#ffffff");
  });
});

describe("alpha", () => {
  it("writes rgba", () => {
    expect(alpha("#7b61ff", 0.28)).toBe("rgba(123, 97, 255, 0.28)");
  });
});
