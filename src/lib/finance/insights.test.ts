import { describe, expect, test } from "bun:test";
import { periodAt, shiftPeriod } from "./period";
import type { Cycle } from "./schemas";
import { isoDay, parseDay } from "./dates";
import {
  busiestWeekday,
  categoryComparisons,
  daysSinceLastSpending,
  lastOutings,
  periodComparison,
  mostExpensiveDay,
  mostExpensiveOuting,
  mostVisitedCounterparty,
  startOfWeek,
  toInsightSpending,
  topTotals,
  weekday,
  weeklyTotals,
  type InsightSpending,
} from "./insights";

const line = (date: string, amount: number, extra: Partial<InsightSpending> = {}): InsightSpending => ({
  day: parseDay(date),
  paid: parseDay(date),
  amount,
  categoryId: null,
  counterpartyId: null,
  outingId: null,
  ...extra,
});

/** Calendar-month periods (no income): the one containing `day`, the one before and `day`. */
const months = (day: string) => {
  const today = parseDay(day);
  const period = periodAt(undefined, today);
  return [period, shiftPeriod(undefined, period, -1), today] as const;
};

describe("insights", () => {
  test("converts repository spendings to cents", () => {
    expect(
      toInsightSpending({ date: "2026-03-10", amount: 12.5, categoryId: 1, counterpartyId: null, outingId: 2 }),
    ).toEqual({ day: parseDay("2026-03-10"), paid: parseDay("2026-03-10"), amount: 1250, categoryId: 1, counterpartyId: null, outingId: 2 });
    expect(toInsightSpending({ date: "2026-03-10", amount: 0.29, categoryId: null, counterpartyId: null, outingId: null }).amount).toBe(29);
  });

  test("an outing's spending counts on the outing's date, paid stays the payment date", () => {
    const tikkie = toInsightSpending(
      { date: "2026-03-17", amount: -5, categoryId: null, counterpartyId: null, outingId: 2 },
      new Map([[2, "2026-03-10"]]),
    );
    expect(tikkie.day).toBe(parseDay("2026-03-10"));
    expect(tikkie.paid).toBe(parseDay("2026-03-17"));
    expect(daysSinceLastSpending([line("2026-03-01", 100, { paid: parseDay("2026-03-05") })], parseDay("2026-03-06"))).toBe(1);
  });

  test("period comparison per category, biggest this period first", () => {
    const spendings = [
      line("2026-02-10", 500, { categoryId: 1 }),
      line("2026-03-02", 300, { categoryId: 1 }),
      line("2026-03-03", 800, { categoryId: 2 }),
      line("2026-03-04", 200),
      line("2026-01-05", 900, { categoryId: 3 }),
      line("2026-03-05", 400, { categoryId: 4 }),
      line("2026-03-06", -400, { categoryId: 4 }),
    ];
    const result = categoryComparisons(spendings, ...months("2026-03-10"));
    expect(result.map((c) => c.id)).toEqual([2, 1, null]);
    expect(result[1].comparison.total).toBe(300);
    expect(result[1].comparison.previousSoFar).toBe(500);
    expect(result[0].comparison.previousTotal).toBe(0);
  });

  test("week starts", () => {
    // 2026-03-16 is a Monday.
    expect(isoDay(startOfWeek(parseDay("2026-03-16")))).toBe("2026-03-16");
    expect(isoDay(startOfWeek(parseDay("2026-03-22")))).toBe("2026-03-16");
    expect(weekday(parseDay("2026-03-22"))).toBe(6);
    expect(isoDay(startOfWeek(parseDay("1970-01-01")))).toBe("1969-12-29");
  });

  test("this period vs the same point of the previous one, refunds net", () => {
    const spendings = [
      line("2026-02-02", 1000),
      line("2026-02-10", 500),
      line("2026-02-20", 2000),
      line("2026-03-01", 1250),
      line("2026-03-05", -250),
      line("2026-03-11", 9999), // after today
    ];
    const c = periodComparison(spendings, ...months("2026-03-10"));
    expect(c.total).toBe(1000);
    expect(c.previousSoFar).toBe(1500);
    expect(c.previousTotal).toBe(3500);
    expect(c.dailyAverage).toBe(100);
    expect(c.current).toHaveLength(10);
    expect(c.current[0]).toEqual({ x: 1, value: 1250 });
    expect(c.current[4]).toEqual({ x: 5, value: 1000 });
    expect(c.previous).toHaveLength(28);
    expect(c.previous.at(-1)).toEqual({ x: 28, value: 3500 });
  });

  test("previous period shorter than today's day of the period counts in full", () => {
    const c = periodComparison([line("2026-02-28", 700), line("2026-03-31", 100)], ...months("2026-03-31"));
    expect(c.previousSoFar).toBe(700);
    expect(c.total).toBe(100);
  });

  test("termijn from a pay day: day of the period, not of the month", () => {
    const cycle: Cycle = { type: "monthly", day: 15 };
    const today = parseDay("2026-12-06");
    const period = periodAt(cycle, today);
    const spendings = [line("2026-10-30", 100), line("2026-11-14", 200), line("2026-11-15", 300), line("2026-12-06", 50)];
    const c = periodComparison(spendings, period, shiftPeriod(cycle, period, -1), today);
    expect(c.total).toBe(350);
    expect(c.current).toHaveLength(22);
    expect(c.previousSoFar).toBe(100); // 15 Oct – 5 Nov
    expect(c.previousTotal).toBe(300);
    expect(c.previous).toHaveLength(31);
    expect(c.earlier).toEqual([]);
  });

  test("optional termijn two back: in full, per day of that termijn", () => {
    const [period, previousPeriod, today] = months("2026-03-10");
    const earlierPeriod = shiftPeriod(undefined, period, -2);
    const c = periodComparison([line("2026-01-05", 400), line("2026-01-31", 100)], period, previousPeriod, today, earlierPeriod);
    expect(c.earlier).toHaveLength(31);
    expect(c.earlier[4]).toEqual({ x: 5, value: 400 });
    expect(c.earlier.at(-1)).toEqual({ x: 31, value: 500 });
    expect(c.total).toBe(0);
  });

  test("weekly totals, Monday to Sunday, oldest first", () => {
    const today = parseDay("2026-03-18"); // Wednesday
    const weeks = weeklyTotals(
      [line("2026-03-01", 300), line("2026-03-09", 100), line("2026-03-15", 200), line("2026-03-16", 50), line("2026-03-19", 999)],
      today,
      3,
    );
    expect(weeks.map((w) => isoDay(w.start))).toEqual(["2026-03-02", "2026-03-09", "2026-03-16"]);
    expect(weeks.map((w) => w.total)).toEqual([0, 300, 50]);
  });

  test("top totals with share of the net total", () => {
    const lines = [
      line("2026-03-01", 3000, { categoryId: 1, counterpartyId: 7 }),
      line("2026-03-02", 1000, { categoryId: 2, counterpartyId: 7 }),
      line("2026-03-03", 1000, { categoryId: null }),
      line("2026-03-04", -1000, { categoryId: 2 }),
    ];
    expect(topTotals(lines, "categoryId")).toEqual([
      { id: 1, amount: 3000, count: 1, share: 0.75 },
      { id: null, amount: 1000, count: 1, share: 0.25 },
    ]);
    expect(topTotals(lines, "counterpartyId", 5, true)).toEqual([{ id: 7, amount: 4000, count: 2, share: 1 }]);
    expect(topTotals(lines, "categoryId", 1)).toHaveLength(1);
    expect(topTotals([line("2026-03-01", -500, { categoryId: 1 })], "categoryId")).toEqual([]);
  });

  test("last outings and the most expensive one", () => {
    const outings = [
      { id: 1, name: "Quiz Night", date: "2026-03-01" },
      { id: 2, name: "Bowling", date: "2026-03-20" },
      { id: 3, name: "Board Games", date: null },
      { id: 4, name: "Quiz Night", date: "2026-03-08" },
    ];
    const totals = new Map([
      [1, 1250],
      [2, 9000],
      [3, 4000],
    ]);
    const last = lastOutings(outings, totals, parseDay("2026-03-10"));
    expect(last.map((o) => [o.id, o.total])).toEqual([
      [4, 0],
      [1, 1250],
    ]);
    expect(mostExpensiveOuting(outings, totals)).toMatchObject({ id: 2, total: 9000 });
    expect(mostExpensiveOuting(outings, new Map())).toBeNull();
  });

  test("weetjes", () => {
    const spendings = [
      line("2026-03-02", 1000, { counterpartyId: 1 }),
      line("2026-03-02", 1500, { counterpartyId: 2 }),
      line("2026-03-03", 2500, { counterpartyId: 2 }),
      line("2026-03-04", 300, { counterpartyId: 1 }),
      line("2026-03-05", -200, { counterpartyId: 3 }),
      line("2025-12-30", 99_00, { counterpartyId: 3 }),
    ];
    expect(mostExpensiveDay(spendings)).toEqual({ day: parseDay("2025-12-30"), total: 9900 });
    expect(mostExpensiveDay(spendings.slice(0, 5))).toEqual({ day: parseDay("2026-03-02"), total: 2500 });
    expect(mostExpensiveDay([])).toBeNull();
    expect(daysSinceLastSpending(spendings, parseDay("2026-03-10"))).toBe(6);
    expect(daysSinceLastSpending([line("2026-03-05", -200)], parseDay("2026-03-10"))).toBeNull();
    // Tie on count (2 each): most spent wins; money back doesn't count as a visit.
    expect(mostVisitedCounterparty(spendings, parseDay("2026-01-01"), parseDay("2026-12-31"))).toEqual({
      id: 2,
      count: 2,
      amount: 4000,
    });
    expect(mostVisitedCounterparty([], 0, 100)).toBeNull();
    // 2025-12-30 is a Tuesday.
    expect(busiestWeekday(spendings)).toEqual({ weekday: 1, total: 12400 });
    expect(busiestWeekday([line("2026-03-05", -200)])).toBeNull();
  });
});
