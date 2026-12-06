import { describe, expect, test } from "bun:test";
import {
  chartPeriods,
  outingsSummary,
  periodTotals,
  outingTotals,
  recurringOutings,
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
});
