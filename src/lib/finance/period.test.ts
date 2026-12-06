import { describe, expect, test } from "bun:test";
import { isoDay, parseDay } from "./dates";
import { mainIncome, periodAt, periodHref, periodLength, periodRange, selectedPeriod, shiftPeriod, type Period } from "./period";
import type { Cycle } from "./schemas";

const show = (period: Period) => `${isoDay(period.start)}..${isoDay(period.end)}`;
const at = (cycle: Cycle | undefined, day: string) => show(periodAt(cycle, parseDay(day)));
const monthly = (day: number): Cycle => ({ type: "monthly", day });

describe("main income", () => {
  test("the one marked main, else the first, else none", () => {
    const a = { name: "Salaris", main: false };
    const b = { name: "Bijbaan", main: true };
    expect(mainIncome([a, b])).toBe(b);
    expect(mainIncome([a, { ...b, main: false }])).toBe(a);
    expect(mainIncome([])).toBeUndefined();
  });
});

describe("period", () => {
  test("monthly: from pay day to the day before the next", () => {
    expect(at(monthly(15), "2026-12-06")).toBe("2026-11-15..2026-12-14");
    expect(at(monthly(15), "2026-11-15")).toBe("2026-11-15..2026-12-14");
    expect(at(monthly(15), "2026-12-14")).toBe("2026-11-15..2026-12-14");
    expect(at(monthly(15), "2026-12-15")).toBe("2026-12-15..2027-01-14");
  });

  test("monthly on day 1 is the calendar month", () => {
    expect(at(monthly(1), "2026-02-15")).toBe("2026-02-01..2026-02-28");
  });

  test("day 31 moves to the last day of shorter months", () => {
    expect(at(monthly(31), "2026-02-10")).toBe("2026-01-31..2026-02-27");
    expect(at(monthly(31), "2026-02-28")).toBe("2026-02-28..2026-03-30");
    expect(at(monthly(31), "2026-04-30")).toBe("2026-04-30..2026-05-30");
    expect(at(monthly(31), "2028-02-29")).toBe("2028-02-29..2028-03-30");
  });

  test("yearly", () => {
    const cycle: Cycle = { type: "yearly", month: 6, day: 15 };
    expect(at(cycle, "2026-12-06")).toBe("2026-06-15..2027-06-14");
    expect(at(cycle, "2026-06-14")).toBe("2025-06-15..2026-06-14");
  });

  test("interval, also before the anchor", () => {
    const cycle: Cycle = { type: "interval", days: 28, anchor: "2026-11-20" };
    expect(at(cycle, "2026-12-06")).toBe("2026-11-20..2026-12-17");
    expect(at(cycle, "2026-12-18")).toBe("2026-12-18..2027-01-14");
    expect(at(cycle, "2026-11-19")).toBe("2026-10-23..2026-11-19");
  });

  test("no income: calendar months", () => {
    expect(at(undefined, "2026-12-06")).toBe("2026-12-01..2026-12-31");
    expect(at(undefined, "2028-02-10")).toBe("2028-02-01..2028-02-29");
  });

  test("shifting across the year boundary", () => {
    const cycle = monthly(15);
    const december = periodAt(cycle, parseDay("2026-12-30"));
    expect(show(december)).toBe("2026-12-15..2027-01-14");
    expect(show(shiftPeriod(cycle, december, 1))).toBe("2027-01-15..2027-02-14");
    expect(show(shiftPeriod(cycle, december, -2))).toBe("2026-10-15..2026-11-14");
    expect(shiftPeriod(cycle, december, 0)).toEqual(december);
    const january = periodAt(undefined, parseDay("2027-01-15"));
    expect(show(shiftPeriod(undefined, january, -1))).toBe("2026-12-01..2026-12-31");
    expect(show(shiftPeriod(undefined, january, 12))).toBe("2028-01-01..2028-01-31");
  });

  test("length and range", () => {
    expect(periodRange(periodAt(monthly(15), parseDay("2026-12-06")))).toEqual({ from: "2026-11-15", to: "2026-12-14" });
    expect(periodLength(periodAt(monthly(15), parseDay("2026-03-01")))).toBe(28);
  });

  test("search param: any day picks its period, missing or invalid the current one", () => {
    const cycle = monthly(15);
    const today = parseDay("2026-12-06");
    expect(show(selectedPeriod(cycle, undefined, today).period)).toBe("2026-11-15..2026-12-14");
    expect(show(selectedPeriod(cycle, "2026-13-01", today).period)).toBe("2026-11-15..2026-12-14");
    expect(show(selectedPeriod(cycle, ["2026-10-15"], today).period)).toBe("2026-11-15..2026-12-14");
    expect(show(selectedPeriod(cycle, "2026-10-15", today).period)).toBe("2026-10-15..2026-11-14");
    expect(show(selectedPeriod(cycle, "2026-11-01", today).period)).toBe("2026-10-15..2026-11-14");
  });

  test("href: bare path for the current period", () => {
    const cycle = monthly(15);
    const current = periodAt(cycle, parseDay("2026-12-06"));
    expect(periodHref("/uitgaven", current, current)).toBe("/uitgaven");
    expect(periodHref("/uitgaven", shiftPeriod(cycle, current, -1), current)).toBe("/uitgaven?termijn=2026-10-15");
  });
});
