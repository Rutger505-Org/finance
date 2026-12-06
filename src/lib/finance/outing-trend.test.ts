import { describe, expect, test } from "bun:test";
import {
  chartPeriods,
  labelIndices,
  lastPeriods,
  outingsSummary,
  periodTotals,
  niceTicks,
  outingTotals,
  recurringOutings,
  scaleLinear,
  trendHref,
  trendStats,
} from "./outing-trend";
import { parseDay } from "./dates";
import type { Cycle } from "./schemas";

describe("outing trend", () => {
  test("totals per outing in cents, ignoring unlinked spendings", () => {
    const totals = outingTotals([
      { outingId: 1, amount: 12.5 },
      { outingId: 1, amount: 0.1 },
      { outingId: 1, amount: 0.2 },
      { outingId: 2, amount: -3 },
      { outingId: null, amount: 99 },
    ]);
    expect([...totals]).toEqual([
      [1, 1280],
      [2, -300],
    ]);
  });

  test("groups dated outings by trimmed name, at least two, sorted by day", () => {
    const outings = [
      { id: 1, name: "Quiz Night", date: "2026-03-10" },
      { id: 2, name: " Quiz Night ", date: "2026-01-05" },
      { id: 3, name: "Quiz Night", date: null },
      { id: 4, name: "Board Games", date: "2026-02-01" },
      { id: 5, name: "Board Games", date: null },
      { id: 6, name: "Bowling", date: "2026-02-01" },
      { id: 7, name: "Bowling", date: "2026-04-01" },
      { id: 8, name: "quiz night", date: "2026-05-01" },
    ];
    const groups = recurringOutings(outings, new Map([[1, 2000], [2, 1500]]));
    expect(groups.map((g) => g.name)).toEqual(["Bowling", "Quiz Night"]);
    expect(groups[1].points).toEqual([
      { outingId: 2, day: parseDay("2026-01-05"), total: 1500 },
      { outingId: 1, day: parseDay("2026-03-10"), total: 2000 },
    ]);
    expect(groups[0].points.map((p) => p.total)).toEqual([0, 0]);
  });

  test("stats", () => {
    expect(trendStats([])).toBeNull();
    expect(trendStats([{ total: 1000 }, { total: 2001 }, { total: 1500 }])).toEqual({
      average: 1500,
      min: 1000,
      max: 2001,
    });
  });

  test("ticks start at 0 and cover the max with round steps", () => {
    expect(niceTicks([4321, 1200])).toEqual([0, 1000, 2000, 3000, 4000, 5000]);
    expect(niceTicks([9000])).toEqual([0, 2000, 4000, 6000, 8000, 10000]);
    expect(niceTicks([10000])).toEqual([0, 2000, 4000, 6000, 8000, 10000]);
    expect(niceTicks([0, 0])).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks([-500, 1500])).toEqual([-500, 0, 500, 1000, 1500]);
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

  test("href encodes the trimmed name", () => {
    expect(trendHref(" Quiz & Night ")).toBe("/uitgaven/uitjes/verloop?naam=Quiz%20%26%20Night");
  });
});

describe("outings overview", () => {
  const monthly15: Cycle = { type: "monthly", day: 15 };
  const outings = [
    { id: 1, name: "Quiz Night", date: "2026-01-01" },
    { id: 2, name: "Quiz Night ", date: "2026-02-01" },
    { id: 3, name: "Quiz Night", date: null },
    { id: 4, name: "Bowling", date: "2026-01-21" },
    { id: 5, name: "Bowling", date: "2026-02-20" },
    { id: 6, name: "Birthday", date: "2026-02-06" },
    { id: 7, name: "Board Games", date: "2026-02-11" },
  ];
  const totals = new Map([
    [1, 1000],
    [2, 2001],
    [3, 500],
    [4, 1500],
    [5, 1500],
    [6, 4000],
  ]);
  const recurring = recurringOutings(outings, totals);

  test("summary of all outings: recurring by total, undated and unique names one-off", () => {
    const summary = outingsSummary(outings, totals, recurring);
    expect(summary.recurring).toEqual([
      { name: "Quiz Night", count: 2, total: 3001, average: 1501 },
      { name: "Bowling", count: 2, total: 3000, average: 1500 },
    ]);
    expect(summary.recurringTotal).toBe(6001);
    expect(summary.oneOff).toEqual({ count: 3, total: 4500 });
    expect(summary).toMatchObject({ count: 7, total: 10501 });
  });

  test("summary within a range keeps recurring names, drops undated", () => {
    const summary = outingsSummary(outings, totals, recurring, {
      start: parseDay("2026-01-15"),
      end: parseDay("2026-02-14"),
    });
    expect(summary.recurring).toEqual([
      { name: "Quiz Night", count: 1, total: 2001, average: 2001 },
      { name: "Bowling", count: 1, total: 1500, average: 1500 },
    ]);
    expect(summary.oneOff).toEqual({ count: 2, total: 4000 });
    expect(summary.total).toBe(7501);
  });

  test("empty summary", () => {
    expect(outingsSummary([], new Map(), [])).toEqual({
      count: 0,
      total: 0,
      recurring: [],
      recurringTotal: 0,
      oneOff: { count: 0, total: 0 },
    });
  });

  test("chart periods end at the current termijn and skip empty leading ones", () => {
    const current = {
      start: parseDay("2026-04-15"),
      end: parseDay("2026-05-14"),
    };
    const periods = chartPeriods(monthly15, recurring, current);
    expect(periods.map((p) => p.start)).toEqual(
      ["2025-12-15", "2026-01-15", "2026-02-15", "2026-03-15", "2026-04-15"].map(parseDay),
    );
    expect(periods.at(-1)).toEqual(current);
    expect(chartPeriods(monthly15, recurring, current, 3).map((p) => p.start)).toEqual(
      ["2026-02-15", "2026-03-15", "2026-04-15"].map(parseDay),
    );
    expect(chartPeriods(monthly15, recurring, current, 2)).toEqual([]);
    expect(chartPeriods(monthly15, [], current)).toEqual([]);
  });

  test("chart periods reach a future outing", () => {
    const current = {
      start: parseDay("2025-12-15"),
      end: parseDay("2026-01-14"),
    };
    const periods = chartPeriods(monthly15, recurring, current, 3);
    expect(periods.map((p) => p.start)).toEqual(["2025-12-15", "2026-01-15", "2026-02-15"].map(parseDay));
  });

  test("totals per termijn, 0 without an outing", () => {
    const periods = chartPeriods(monthly15, recurring, {
      start: parseDay("2026-02-15"),
      end: parseDay("2026-03-14"),
    });
    expect(periodTotals(recurring, periods)).toEqual([
      { name: "Bowling", values: [0, 1500, 1500] },
      { name: "Quiz Night", values: [1000, 2001, 0] },
    ]);
  });

  test("last n termijnen", () => {
    const current = {
      start: parseDay("2026-04-15"),
      end: parseDay("2026-05-14"),
    };
    expect(lastPeriods(monthly15, current, 1)).toEqual(current);
    expect(lastPeriods(monthly15, current, 3)).toEqual({
      start: parseDay("2026-02-15"),
      end: current.end,
    });
  });
});
