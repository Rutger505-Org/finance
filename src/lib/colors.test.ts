import { describe, expect, test } from "bun:test";
import { HEAT_CLASSES, PALETTE, assignColors, extraColor, paletteColor } from "./colors";
import { HEAT_LEVELS } from "./finance/outing-calendar";

describe("colors", () => {
  test("palette cycles", () => {
    expect(paletteColor(0)).toBe(PALETTE[0]);
    expect(paletteColor(PALETTE.length + 1)).toBe(PALETTE[1]);
  });

  test("assigned colors follow the palette, fixed ones kept and skipped", () => {
    const colors = assignColors(["a", "b", "c"], new Map([["b", PALETTE[0]]]));
    expect([...colors.values()]).toEqual([PALETTE[1], PALETTE[0], PALETTE[2]]);
    expect(assignColors(["x", "x"]).size).toBe(1);
  });

  test("past the palette every key still gets its own color", () => {
    const keys = Array.from({ length: PALETTE.length * 4 }, (_, i) => `k${i}`);
    const colors = [...assignColors(keys, new Map([["k0", PALETTE[3]]])).values()];
    expect(new Set(colors).size).toBe(keys.length);
    expect(colors.slice(0, 3)).toEqual([PALETTE[3], PALETTE[0], PALETTE[1]]);
    expect(colors[PALETTE.length]).toBe(extraColor(0));
  });

  test("a heat class per calendar level", () => {
    expect(HEAT_CLASSES).toHaveLength(HEAT_LEVELS + 1);
  });
});
