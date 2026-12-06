import { describe, expect, test } from "bun:test";
import { GREENS, greenScale } from "./colors";

const parts = (color: string) => color.match(/\d+/g)!.map(Number);

describe("greenScale", () => {
  test("empty and single", () => {
    expect(greenScale(0)).toEqual([]);
    expect(greenScale(1)).toEqual(["hsl(142 80% 38%)"]);
  });

  test("light to vivid, distinct steps", () => {
    const colors = greenScale(8);
    expect(colors[0]).toBe("hsl(95 55% 72%)");
    expect(colors.at(-1)).toBe("hsl(142 80% 38%)");
    expect(new Set(colors).size).toBe(8);
    const lightness = colors.map((c) => parts(c)[2]);
    for (let i = 1; i < lightness.length; i++) expect(lightness[i]).toBeLessThan(lightness[i - 1]);
  });

  test("GREENS has six shades", () => {
    expect(GREENS).toHaveLength(6);
  });
});
