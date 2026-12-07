import { describe, expect, test } from "bun:test";
import { balanceLine, checkpointX, labelIndices, logTicks, moneyTicks, positiveRuns, niceTicks, scaleLinear, scaleLog } from "./chart";
import { parseDay } from "./finance/dates";
import { money, moneyRounded } from "./format";

describe("chart scales", () => {
  test("ticks start at 0 and cover the max with round steps", () => {
    expect(niceTicks([4321, 1200])).toEqual([0, 1000, 2000, 3000, 4000, 5000]);
    expect(niceTicks([9000])).toEqual([0, 2000, 4000, 6000, 8000, 10000]);
    expect(niceTicks([10000])).toEqual([0, 2000, 4000, 6000, 8000, 10000]);
    expect(niceTicks([0, 0])).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks([-500, 1500])).toEqual([-500, 0, 500, 1000, 1500]);
  });

  test("ticks without zero hug the values, flat lines get room", () => {
    expect(niceTicks([120000, 135000], 4, false)).toEqual([120000, 125000, 130000, 135000]);
    const flat = niceTicks([50000], 4, false);
    expect(flat[0]).toBeLessThanOrEqual(45000);
    expect(flat.at(-1)).toBeGreaterThanOrEqual(55000);
  });

  test("log ticks: 1-2-5 steps around the positive values, ignoring 0 and less", () => {
    expect(logTicks([1500, 4200, 0, -300])).toEqual([1000, 2000, 5000]);
    expect(logTicks([5000])).toEqual([5000, 10000]);
    expect(logTicks([0, -100])).toEqual([]);
  });

  test("log ticks over many decades: the ends and the powers of ten between", () => {
    expect(logTicks([150, 250000])).toEqual([100, 1000, 10000, 100000, 500000]);
    // 1000 sits too close to 500 for a readable label.
    expect(logTicks([900, 250000])).toEqual([500, 10000, 100000, 500000]);
  });

  test("positive runs leave a gap at 0 and less", () => {
    const p = (x: number, y: number) => ({ x, y });
    expect(positiveRuns([p(0, 100), p(1, 0), p(2, 300), p(3, 400), p(4, -5)])).toEqual([
      [p(0, 100)],
      [p(2, 300), p(3, 400)],
    ]);
    expect(positiveRuns([p(0, 0)])).toEqual([]);
  });

  test("log scale", () => {
    const y = scaleLog([100, 10000], [200, 0]);
    expect(y(100)).toBe(200);
    expect(y(1000)).toBe(100);
    expect(y(10000)).toBe(0);
  });

  test("money tick labels: whole euros unless a tick has cents", () => {
    expect(moneyTicks([0, 1000])).toEqual([moneyRounded(0), moneyRounded(1000)]);
    expect(moneyTicks([0, 20])).toEqual([money(0), money(20)]);
    expect(moneyRounded(1000)).not.toContain(",");
  });

  test("linear scale", () => {
    const y = scaleLinear([0, 100], [200, 0]);
    expect(y(0)).toBe(200);
    expect(y(25)).toBe(150);
    expect(scaleLinear([5, 5], [0, 100])(5)).toBe(50);
  });

  test("labels thinned to keep a minimum gap", () => {
    expect(labelIndices([], 10)).toEqual([]);
    expect(labelIndices([0], 10)).toEqual([0]);
    expect(labelIndices([0, 100], 10)).toEqual([0, 1]);
    expect(labelIndices([0, 5], 10)).toEqual([0]);
    expect(labelIndices([0, 5, 12, 20, 25, 33], 10)).toEqual([0, 2, 5]);
  });
});

describe("balance line", () => {
  const d = (iso: string) => parseDay(iso);

  test("timed checkpoint sits at its time of day, untimed at the end of the day", () => {
    expect(checkpointX({ date: "2026-03-02", time: "12:00" })).toBe(d("2026-03-02") - 0.5);
    expect(checkpointX({ date: "2026-03-02", time: null })).toBe(d("2026-03-02"));
  });

  test("steps from expected to counted at each checkpoint", () => {
    const points = [
      { date: "2026-03-01", balance: null },
      { date: "2026-03-02", balance: 10000 },
      { date: "2026-03-03", balance: 8000 },
    ];
    const checkpoints = [
      { date: "2026-03-02", time: "06:00", amount: 12000, expected: null, difference: null },
      { date: "2026-03-03", time: "18:00", amount: 9000, expected: 9500, difference: -500 },
    ];
    expect(balanceLine(points, checkpoints)).toEqual([
      { x: d("2026-03-02") - 0.75, y: 12000 },
      { x: d("2026-03-02"), y: 10000 },
      { x: d("2026-03-03") - 0.25, y: 9500 },
      { x: d("2026-03-03") - 0.25, y: 9000 },
      { x: d("2026-03-03"), y: 8000 },
    ]);
  });

  test("empty without a known balance", () => {
    expect(balanceLine([{ date: "2026-03-01", balance: null }], [])).toEqual([]);
  });
});
