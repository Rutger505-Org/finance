import { describe, expect, test } from "bun:test";
import {
  CHART_TERMS,
  chartPeriods,
  OTHER_OUTINGS,
  outingNights,
  recurringNames,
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

describe("outings per termijn", () => {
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

  test("chart periods: the last CHART_TERMS ending at the current termijn, skipping empty leading ones", () => {
    const current = {
      start: parseDay("2026-04-15"),
      end: parseDay("2026-05-14"),
    };
    expect(CHART_TERMS).toBe(3);
    const periods = chartPeriods(monthly15, recurring, current);
    expect(periods.map((p) => p.start)).toEqual(["2026-02-15", "2026-03-15", "2026-04-15"].map(parseDay));
    expect(periods.at(-1)).toEqual(current);
    expect(chartPeriods(monthly15, recurring, current, 5).map((p) => p.start)).toEqual(
      ["2025-12-15", "2026-01-15", "2026-02-15", "2026-03-15", "2026-04-15"].map(parseDay),
    );
    expect(chartPeriods(monthly15, recurring, current, 2)).toEqual([]);
    expect(chartPeriods(monthly15, [], current)).toEqual([]);
  });

  test("chart periods never go past the current termijn for a future outing", () => {
    const current = {
      start: parseDay("2025-12-15"),
      end: parseDay("2026-01-14"),
    };
    // Only Quiz Night on 2026-01-01 lies in or before the current termijn; the rest is in the future.
    expect(chartPeriods(monthly15, recurring, current)).toEqual([current]);
    const future = [{ name: "Festival", points: [{ day: parseDay("2026-07-01"), total: 9000 }] }];
    expect(chartPeriods(monthly15, future, current)).toEqual([]);
    const both = [...future, { name: "Bowling", points: [{ day: parseDay("2025-11-20"), total: 1500 }] }];
    expect(chartPeriods(monthly15, both, current).map((p) => p.start)).toEqual(
      ["2025-11-15", "2025-12-15"].map(parseDay),
    );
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

describe("outing nights", () => {
  const outings = [
    { id: 1, name: "Quiz Night", date: "2026-03-10" },
    { id: 2, name: "Quiz Night", date: "2026-04-10" },
    { id: 3, name: "Birthday", date: "2026-03-20" },
    { id: 4, name: "Quiz Night", date: null },
  ];

  test("recurring names need two dated outings", () => {
    expect([...recurringNames(outings)]).toEqual(["Quiz Night"]);
  });

  const monthly15: Cycle = { type: "monthly", day: 15 };
  // Current termijn 15 Apr - 14 May; the last three start 15 Feb.
  const current = { start: parseDay("2026-04-15"), end: parseDay("2026-05-14") };
  const nights = (
    spendings: { date: string; amount: number; outingId: number | null }[],
    list: { id: number; name: string; date: string | null; endDate?: string | null }[] = outings,
  ) => outingNights(spendings, list, monthly15, current);

  test("every outing on its own day with its own total, recurring names apart, the rest together", () => {
    const list = [...outings, { id: 5, name: "Quiz Night", date: "2026-03-25" }, { id: 6, name: "Picnic", date: null }];
    const { periods, series } = nights(
      [
        { date: "2026-01-02", amount: 25, outingId: 1 },
        { date: "2026-03-10", amount: 5.5, outingId: 1 },
        { date: "2026-04-10", amount: 12, outingId: 2 },
        { date: "2026-03-26", amount: 8, outingId: 5 },
        { date: "2026-03-01", amount: 10, outingId: 3 },
        { date: "2026-03-06", amount: 3, outingId: 4 },
        { date: "2026-03-05", amount: 4, outingId: 4 },
        { date: "2026-04-20", amount: 7, outingId: 6 },
        { date: "2026-03-05", amount: 99, outingId: null },
      ],
      list,
    );
    expect(periods.map((p) => p.start)).toEqual(["2026-02-15", "2026-03-15", "2026-04-15"].map(parseDay));
    expect(series).toEqual([
      {
        name: "Quiz Night",
        nights: [
          // Two nights in one termijn stay two points; the label carries the date, as in the pie.
          { outingId: 1, day: parseDay("2026-03-10"), total: 3050, label: "Quiz Night · 10 mrt 26" },
          { outingId: 5, day: parseDay("2026-03-25"), total: 800, label: "Quiz Night · 25 mrt 26" },
          { outingId: 2, day: parseDay("2026-04-10"), total: 1200, label: "Quiz Night · 10 apr 26" },
        ],
      },
      {
        name: OTHER_OUTINGS,
        nights: [
          // Undated: on the earliest payment date of its spendings, also with a recurring name.
          { outingId: 4, day: parseDay("2026-03-05"), total: 700, label: "Quiz Night · zonder datum" },
          { outingId: 3, day: parseDay("2026-03-20"), total: 1000, label: "Birthday" },
          { outingId: 6, day: parseDay("2026-04-20"), total: 700, label: "Picnic" },
        ],
      },
    ]);
  });

  test("only the last termijnen up to the current one, refunded nights too, no leading empty termijnen", () => {
    const { periods, series } = nights([
      { date: "2026-02-01", amount: 30, outingId: 3 }, // counts on 20 Mar, in range
      { date: "2026-01-20", amount: 15, outingId: 4 }, // undated, before the range
      { date: "2026-04-10", amount: 20, outingId: 2 },
      { date: "2026-04-12", amount: -20, outingId: 2 }, // fully refunded
      { date: "2026-06-01", amount: 50, outingId: 7 }, // unknown outing, future
    ]);
    expect(periods.map((p) => p.start)).toEqual(["2026-03-15", "2026-04-15"].map(parseDay));
    expect(series).toEqual([
      // Linear axis: a fully refunded night still shows, at 0.
      { name: "Quiz Night", nights: [{ outingId: 2, day: parseDay("2026-04-10"), total: 0, label: "Quiz Night" }] },
      { name: OTHER_OUTINGS, nights: [{ outingId: 3, day: parseDay("2026-03-20"), total: 3000, label: "Birthday" }] },
    ]);
  });

  test("trips stay out, also when deciding which names recur", () => {
    const list = [
      { id: 1, name: "Quiz Night", date: "2026-03-10", endDate: null },
      { id: 2, name: "Quiz Night", date: "2026-04-10", endDate: "2026-04-12" },
      { id: 3, name: "Road Trip", date: "2026-03-20", endDate: "2026-03-23" },
    ];
    const { series } = nights(
      [
        { date: "2026-03-10", amount: 10, outingId: 1 },
        { date: "2026-04-10", amount: 300, outingId: 2 },
        { date: "2026-03-21", amount: 400, outingId: 3 },
      ],
      list,
    );
    // One single-day Quiz Night left: not recurring, so in the rest.
    expect(series).toEqual([
      { name: OTHER_OUTINGS, nights: [{ outingId: 1, day: parseDay("2026-03-10"), total: 1000, label: "Quiz Night" }] },
    ]);
    expect(nights([{ date: "2026-03-21", amount: 400, outingId: 3 }], list)).toEqual({ periods: [], series: [] });
  });

  test("an unknown outing reads as such; nothing in range, no periods", () => {
    expect(nights([{ date: "2026-05-01", amount: 5, outingId: 9 }]).series).toEqual([
      { name: OTHER_OUTINGS, nights: [{ outingId: 9, day: parseDay("2026-05-01"), total: 500, label: "Onbekend uitje #9" }] },
    ]);
    expect(nights([])).toEqual({ periods: [], series: [] });
    expect(nights([{ date: "2026-01-01", amount: 5, outingId: 9 }])).toEqual({ periods: [], series: [] });
  });
});
