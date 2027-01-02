import { describe, expect, it } from "vitest";
import { LENS_KEYS, LENS_VISUAL, lensShapeClass } from "@/components/game/observation/lensVisual";

describe("lens dual-coding", () => {
  it("keeps every observation lens identifiable without color", () => {
    const visuals = LENS_KEYS.map((lens) => LENS_VISUAL[lens]);
    expect([...LENS_KEYS].sort()).toEqual(Object.keys(LENS_VISUAL).sort());
    expect(visuals.length).toBeGreaterThan(1);
    const labels = visuals.map(({ label }) => label.trim().toLowerCase());
    const shapes = visuals.map(({ shape }) => lensShapeClass(shape).trim());

    expect(labels).not.toContain("");
    expect(shapes).not.toContain("");
    expect(new Set(labels).size).toBe(visuals.length);
    expect(new Set(shapes).size).toBe(visuals.length);
  });

  it("uses remappable signal tokens across color-vision modes", () => {
    const visuals = Object.values(LENS_VISUAL);
    expect(visuals.length).toBeGreaterThan(0);
    for (const { className } of visuals) {
      expect(className).toMatch(/^signal-\S+$/);
    }
  });
});
