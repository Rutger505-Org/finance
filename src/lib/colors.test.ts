import { describe, expect, test } from "bun:test";
import { HEAT_CLASSES, PALETTE, assignColors, paletteColor } from "./colors";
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

  test("a heat class per calendar level", () => {
    expect(HEAT_CLASSES).toHaveLength(HEAT_LEVELS + 1);
  });
});
