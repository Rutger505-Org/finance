import { constantAmount as c } from "./amounts";
import { describe, expect, test } from "bun:test";
import { isoDay, parseDay } from "./dates";
import { potBalance, potContributions, potsPerMonth, potsPerTerm, potSummary, termsBetween, termsPerYear, toWithdraw } from "./pots";
import type { Cycle } from "./schemas";

const d = parseDay;
/** Termijnen from the 25th through the 24th. */
const salary: Cycle = { type: "monthly", day: 25 };
const kleding = { id: 1, amounts: c(2000), from: d("2026-08-10") };

describe("termsBetween", () => {
  test("every termijn overlapping the range, the first containing `from`", () => {
    expect(termsBetween(salary, d("2026-08-10"), d("2026-10-25")).map((t) => [isoDay(t.start), isoDay(t.end)])).toEqual([
      ["2026-07-25", "2026-08-24"],
      ["2026-08-25", "2026-09-24"],
      ["2026-09-25", "2026-10-24"],
      ["2026-10-25", "2026-11-24"],
    ]);
  });
  test("none when from is after until", () => {
    expect(termsBetween(salary, d("2026-11-01"), d("2026-10-25"))).toEqual([]);
  });
  test("calendar months without a main income", () => {
    expect(termsBetween(undefined, d("2026-09-15"), d("2026-10-02")).map((t) => isoDay(t.start))).toEqual([
      "2026-09-01",
      "2026-10-01",
    ]);
  });
});

describe("potContributions", () => {
  test("one per termijn through the current one; the first dated `from`", () => {
    expect(potContributions(kleding, salary, d("2026-10-25")).map((c) => [isoDay(c.day), c.amount])).toEqual([
      ["2026-08-10", 2000],
      ["2026-08-25", 2000],
      ["2026-09-25", 2000],
      ["2026-10-25", 2000],
    ]);
  });
  test("none after the termijn of the pot's `until`", () => {
    expect(potContributions({ ...kleding, until: d("2026-09-01") }, salary, d("2026-10-25")).map((c) => isoDay(c.day))).toEqual([
      "2026-08-10",
      "2026-08-25",
    ]);
  });
  test("a pot starting in the future has none yet", () => {
    expect(potContributions({ ...kleding, from: d("2026-12-01") }, salary, d("2026-10-25"))).toEqual([]);
  });
});

describe("potSummary", () => {
  const spendings = [
    { potId: 1, day: d("2026-08-30"), amount: 3500 },
    { potId: 1, day: d("2026-10-01"), amount: 1000 },
    { potId: 1, day: d("2026-10-02"), amount: -500 },
    { potId: 2, day: d("2026-10-01"), amount: 9999 },
    { potId: null, day: d("2026-10-01"), amount: 9999 },
    { potId: 1, day: d("2026-10-26"), amount: 700 },
  ];

  test("contributed vs spent through today; other pots, no pot and later spendings don't count", () => {
    const summary = potSummary(kleding, spendings, salary, d("2026-10-25"));
    expect(summary.contributed).toBe(8000);
    expect(summary.spent).toBe(4000);
    expect(summary.balance).toBe(4000);
    expect(potBalance(kleding, spendings, salary, d("2026-10-25"))).toBe(4000);
    expect(summary.perTerm.map((t) => [isoDay(t.start), t.contributed, t.spent])).toEqual([
      ["2026-07-25", 2000, 0],
      ["2026-08-25", 2000, 3500],
      ["2026-09-25", 2000, 500],
      ["2026-10-25", 2000, 0],
    ]);
    expect(summary.averageSpentPerTerm).toBe(1000);
  });

  test("a balance can go negative; a spending before `from` adds earlier termijnen", () => {
    const summary = potSummary(
      { id: 1, amounts: c(1000), from: d("2026-10-01") },
      [{ potId: 1, day: d("2026-09-01"), amount: 5000 }],
      salary,
      d("2026-10-25"),
    );
    expect(summary.contributed).toBe(2000);
    expect(summary.balance).toBe(-3000);
    expect(summary.perTerm.map((t) => [isoDay(t.start), t.contributed, t.spent])).toEqual([
      ["2026-08-25", 0, 5000],
      ["2026-09-25", 1000, 0],
      ["2026-10-25", 1000, 0],
    ]);
  });

  test("a future pot has no termijnen and no average", () => {
    const summary = potSummary({ ...kleding, from: d("2027-01-01") }, [], salary, d("2026-10-25"));
    expect(summary).toEqual({ contributed: 0, spent: 0, balance: 0, perTerm: [], averageSpentPerTerm: null });
  });
});

describe("potsPerTerm", () => {
  test("pots contributing in the termijn of the day: from on or before its last day", () => {
    const pots = [kleding, { id: 2, amounts: c(1500), from: d("2026-11-20") }, { id: 3, amounts: c(500), from: d("2026-11-25") }];
    expect(potsPerTerm(pots, salary, d("2026-10-30"))).toBe(3500);
    expect(potsPerTerm(pots, salary, d("2026-11-25"))).toBe(4000);
    expect(potsPerTerm([{ ...kleding, until: d("2026-10-24") }], salary, d("2026-10-30"))).toBe(0);
    expect(potsPerTerm([{ ...kleding, until: d("2026-10-25") }], salary, d("2026-10-30"))).toBe(2000);
  });
  test("termijnen per year follow the main income, else months", () => {
    expect(termsPerYear(salary)).toBe(12);
    expect(termsPerYear({ type: "interval", days: 14, anchor: "2026-01-02" })).toBeCloseTo(365.2425 / 14, 1);
    expect(termsPerYear(undefined)).toBe(12);
  });
});

describe("toWithdraw", () => {
  test("pot spendings minus withdrawals; spendings without a pot don't count", () => {
    const spendings = [
      { potId: 1, amount: 3500 },
      { potId: 2, amount: 1000 },
      { potId: null, amount: 9999 },
    ];
    expect(toWithdraw(spendings, [])).toBe(4500);
    expect(toWithdraw(spendings, [{ amount: 3500 }])).toBe(1000);
    expect(toWithdraw(spendings, [{ amount: 5000 }])).toBe(-500);
  });
});

describe("potsPerMonth", () => {
  const today = d("2026-10-30");
  test("empty: 0", () => {
    expect(potsPerMonth([], salary, today)).toBe(0);
  });
  test("sums running pots; a future from already counts", () => {
    const pots = [kleding, { id: 2, amounts: c(1500), from: d("2027-01-01") }];
    expect(potsPerMonth(pots, salary, today)).toBe(3500);
  });
  test("until before today counts 0; until today or later counts", () => {
    const pots = [
      { ...kleding, until: d("2026-10-29") },
      { id: 2, amounts: c(1500), from: d("2026-01-01"), until: today },
      { id: 3, amounts: c(500), from: d("2026-01-01"), until: d("2027-06-30") },
    ];
    expect(potsPerMonth(pots, salary, today)).toBe(2000);
  });
  test("termijn to month via the cycle; calendar months without one", () => {
    const fourWeekly: Cycle = { type: "interval", days: 28, anchor: "2026-10-23" };
    expect(potsPerMonth([kleding], fourWeekly, today)).toBeCloseTo((2000 * 365.2425) / 28 / 12, 6);
    expect(potsPerMonth([kleding], undefined, today)).toBe(2000);
  });
});

describe("amount timeline", () => {
  const raised = { ...kleding, amounts: [{ from: null, amount: 2000 }, { from: d("2026-10-01"), amount: 3000 }] };

  test("a change counts from the first termijn starting on or after its date; earlier contributions stay", () => {
    expect(potContributions(raised, salary, d("2026-11-30")).map((c) => [isoDay(c.day), c.amount])).toEqual([
      ["2026-08-10", 2000],
      ["2026-08-25", 2000],
      ["2026-09-25", 2000],
      ["2026-10-25", 3000],
      ["2026-11-25", 3000],
    ]);
    const before = d("2026-10-24");
    expect(potSummary(raised, [], salary, before)).toEqual(potSummary(kleding, [], salary, before));
  });

  test("per termijn and per month use the amount of the termijn of the day", () => {
    expect(potsPerTerm([raised], salary, d("2026-10-24"))).toBe(2000);
    expect(potsPerTerm([raised], salary, d("2026-10-25"))).toBe(3000);
    expect(potsPerMonth([raised], salary, d("2026-10-25"))).toBe(3000);
  });
});
