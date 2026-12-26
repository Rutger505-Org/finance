import { describe, expect, test } from "bun:test";
import { isoDay, parseDay } from "./dates";
import { periodAt } from "./period";
import type { Cycle } from "./schemas";
import { earlierTerms, ESTIMATE_TERMS, potEstimate, trend } from "./trends";

const d = parseDay;
/** Termijnen from the 25th through the 24th. */
const salary: Cycle = { type: "monthly", day: 25 };
const today = d("2026-10-31");
const s = (day: string, amount: number) => ({ day: d(day), amount });

describe("earlierTerms", () => {
  test("up to `count` termijnen before, oldest first, from the termijn of `since`", () => {
    const term = periodAt(salary, today);
    expect(earlierTerms(salary, term, d("2026-08-10"), 6).map((t) => isoDay(t.start))).toEqual([
      "2026-07-25",
      "2026-08-25",
      "2026-09-25",
    ]);
    expect(earlierTerms(salary, term, d("2025-01-01"), 2).map((t) => isoDay(t.start))).toEqual(["2026-08-25", "2026-09-25"]);
  });
  test("none when the data starts in the termijn itself", () => {
    expect(earlierTerms(salary, periodAt(salary, today), d("2026-10-26"), 6)).toEqual([]);
  });
});

describe("trend", () => {
  const spendings = [
    // 25 aug termijn: 30 by day 7, 100 in full.
    s("2026-08-26", 3000),
    s("2026-09-20", 7000),
    // 25 sep termijn: 10 by day 7, 50 in full.
    s("2026-09-27", 1000),
    s("2026-10-10", 4000),
    // This termijn (25 oct, day 7 = 31 oct): 25 so far, one later outing spending doesn't count yet.
    s("2026-10-26", 2500),
    s("2026-11-10", 9900),
  ];

  test("a termijn under way against earlier ones up to the same day of the termijn", () => {
    const { term } = trend(spendings, salary, periodAt(salary, today), today, d("2026-08-25"));
    expect(isoDay(term.through)).toBe("2026-10-31");
    expect(term.soFar).toBe(2500);
    expect(term.earlier.map((t) => t.spent)).toEqual([10000, 5000]);
    expect(term.average).toBe(2000);
    expect(term.difference).toBe(500);
  });

  test("a finished termijn compares whole termijnen", () => {
    const { term } = trend(spendings, salary, periodAt(salary, d("2026-10-01")), today, d("2026-08-25"));
    expect(term.soFar).toBe(5000);
    expect(term.average).toBe(10000);
    expect(term.difference).toBe(-5000);
  });

  test("no earlier termijnen before `since`: no average", () => {
    const { term } = trend(spendings, salary, periodAt(salary, today), today, d("2026-10-25"));
    expect(term.earlier).toEqual([]);
    expect(term.average).toBeNull();
    expect(term.difference).toBeNull();
  });

  test("the week so far against earlier weeks up to the same weekday", () => {
    // Sat 31 Oct 2026: this week Mon 26 – Sun 1 Nov.
    const weekly = [
      s("2026-10-12", 1000), // Mon two weeks back: counts
      s("2026-10-18", 5000), // Sun two weeks back: after Saturday, not at the same point
      s("2026-10-21", 2000), // Wed last week
      s("2026-10-26", 4000), // this Monday
    ];
    const { week } = trend(weekly, salary, periodAt(salary, today), today, d("2026-10-12"), 6, 8);
    expect([isoDay(week.period.start), isoDay(week.period.end)]).toEqual(["2026-10-26", "2026-11-01"]);
    expect(week.earlier.map((w) => [isoDay(w.start), w.spent])).toEqual([
      ["2026-10-12", 6000],
      ["2026-10-19", 2000],
    ]);
    expect(week.soFar).toBe(4000);
    expect(week.average).toBe(1500);
    expect(week.difference).toBe(2500);
  });

  test("calendar months without a main income", () => {
    const { term } = trend([s("2026-09-03", 1200), s("2026-10-02", 800)], undefined, periodAt(undefined, d("2026-10-05")), d("2026-10-05"), d("2026-09-01"));
    expect(isoDay(term.period.start)).toBe("2026-10-01");
    expect(term.average).toBe(1200);
  });
});

describe("potEstimate", () => {
  test("average of the last two complete termijnen, rounded up to whole euros, applied from the next termijn", () => {
    const spendings = [s("2026-07-30", 50000), s("2026-08-30", 10050), s("2026-09-30", 4000), s("2026-10-26", 99999)];
    const estimate = potEstimate(spendings, salary, today, d("2026-06-25"))!;
    expect(estimate.basis.map((t) => [isoDay(t.start), t.spent])).toEqual([
      ["2026-08-25", 10050],
      ["2026-09-25", 4000],
    ]);
    expect(estimate).toMatchObject({ average: 7025, suggested: 7100 });
    expect(isoDay(estimate.from)).toBe("2026-11-25");
    // 30.5 days per termijn on average: 7025 × 7 / 30.5.
    expect(estimate.perWeek).toBe(Math.round((7025 * 7) / 30.5));
  });

  test("one termijn when only one is complete since `since`", () => {
    const estimate = potEstimate([s("2026-08-30", 9999), s("2026-09-30", 3000)], salary, today, d("2026-09-25"))!;
    expect(estimate.basis).toHaveLength(1);
    expect(estimate).toMatchObject({ average: 3000, suggested: 3000 });
  });

  test("empty termijnen count as zero; refunds can't make it negative", () => {
    expect(potEstimate([s("2026-09-30", 3000)], salary, today, d("2026-08-25"))).toMatchObject({ average: 1500, suggested: 1500 });
    expect(potEstimate([s("2026-09-30", -3000)], salary, today, d("2026-09-25"))).toMatchObject({ suggested: 0 });
  });

  test("null without a complete termijn", () => {
    expect(potEstimate([s("2026-10-26", 1000)], salary, today, d("2026-10-26"))).toBeNull();
  });

  test("two termijnen by default", () => {
    expect(ESTIMATE_TERMS).toBe(2);
  });
});
