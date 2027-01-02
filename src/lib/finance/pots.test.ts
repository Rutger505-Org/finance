import { constantAmount as c } from "./amounts";
import { describe, expect, test } from "bun:test";
import { isoDay, parseDay } from "./dates";
import {
  potBalance,
  potContributions,
  potsPerTerm,
  potSummary,
  potTerm,
  potSchedule,
  potWeeks,
  savingPotStarts,
  suggestPot,
  termsBetween,
  termShare,
  termsPerYear,
  termWeeks,
  overspendings,
  toWithdraw,
  withoutPot,
} from "./pots";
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

  test("Over pays what an empty pot can't; a saving pot counts a spending when paid, also for an outing before `from`", () => {
    const summary = potSummary(
      { id: 1, amounts: c(1000), from: d("2026-10-01") },
      [{ potId: 1, day: d("2026-09-01"), paid: d("2026-10-02"), amount: 5000 }],
      salary,
      d("2026-10-25"),
    );
    expect(summary.contributed).toBe(2000);
    expect(summary).toMatchObject({ fromLeftover: 4000, balance: 1000 });
    expect(summary.perTerm.map((t) => [isoDay(t.start), t.contributed, t.spent, t.fromLeftover, t.balance])).toEqual([
      ["2026-09-25", 1000, 5000, 4000, 0],
      ["2026-10-25", 1000, 0, 0, 1000],
    ]);
  });

  test("a spending paid before `from` is history: not in the balance or termijnen", () => {
    const pot = { id: 1, amounts: c(1000), from: d("2026-10-01") };
    const history = [{ potId: 1, day: d("2026-09-01"), amount: 5000 }];
    const summary = potSummary(pot, history, salary, d("2026-10-25"));
    expect(summary).toMatchObject({ contributed: 2000, spent: 0, balance: 2000 });
    expect(summary.perTerm.map((t) => isoDay(t.start))).toEqual(["2026-09-25", "2026-10-25"]);
    expect(potSummary({ ...pot, kind: "running" }, history, salary, d("2026-10-25")).balance).toBe(1000);
  });

  test("a future pot has no termijnen and no average", () => {
    const summary = potSummary({ ...kleding, from: d("2027-01-01") }, [], salary, d("2026-10-25"));
    expect(summary).toMatchObject({ contributed: 0, toppedUp: 0, spent: 0, balance: 0, perTerm: [], averageSpentPerTerm: null });
    expect(summary.current).toMatchObject({ contributed: 0, toppedUp: 0, spent: 0 });
  });

  test("saving: top-ups through today add to the balance, in their termijn", () => {
    const topUps = [
      { potId: 1, day: d("2026-09-01"), amount: 2500 },
      { potId: 2, day: d("2026-09-01"), amount: 9999 },
      { potId: 1, day: d("2026-10-26"), amount: 9999 },
    ];
    const summary = potSummary(kleding, spendings, salary, d("2026-10-25"), topUps);
    expect(summary.toppedUp).toBe(2500);
    expect(summary.balance).toBe(6500);
    expect(summary.perTerm.map((t) => t.toppedUp)).toEqual([0, 2500, 0, 0]);
    expect(potBalance(kleding, spendings, salary, d("2026-10-25"), topUps)).toBe(6500);
  });

  test("running: balance is this termijn's budget minus this termijn's spendings, nothing carries over", () => {
    const running = { ...kleding, kind: "running" as const };
    const thisTerm = [...spendings, { potId: 1, day: d("2026-10-25"), amount: 1200 }];
    const summary = potSummary(running, thisTerm, salary, d("2026-10-25"), [{ potId: 1, day: d("2026-09-01"), amount: 2500 }]);
    expect(summary.current).toMatchObject({ start: d("2026-10-25"), contributed: 2000, toppedUp: 0, spent: 1200 });
    expect(summary.balance).toBe(800);
    expect(summary.toppedUp).toBe(0);
    expect(summary.contributed).toBe(8000);
    expect(summary.spent).toBe(5200);
    expect(potSummary(running, thisTerm, salary, d("2026-10-24")).balance).toBe(2000 - 500);
  });

  test("running: the budget is the amount valid on the termijn's first day; 0 after until", () => {
    const running = {
      ...kleding,
      kind: "running" as const,
      amounts: [{ from: null, amount: 2000 }, { from: d("2026-10-01"), amount: 3000 }],
    };
    expect(potSummary(running, [], salary, d("2026-10-24")).balance).toBe(2000);
    expect(potSummary(running, [], salary, d("2026-10-25")).balance).toBe(3000);
    expect(potSummary({ ...running, until: d("2026-10-24") }, [], salary, d("2026-10-25")).balance).toBe(0);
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
  test("running pots move no money: left out", () => {
    expect(potsPerTerm([kleding, { id: 2, kind: "running", amounts: c(1500), from: d("2026-01-01") }], salary, d("2026-10-30"))).toBe(2000);
  });
  test("termijnen per year follow the main income, else months", () => {
    expect(termsPerYear(salary)).toBe(12);
    expect(termsPerYear({ type: "interval", days: 14, anchor: "2026-01-02" })).toBeCloseTo(365.2425 / 14, 1);
    expect(termsPerYear(undefined)).toBe(12);
  });
});

describe("overspendings", () => {
  const pot = { id: 1, amounts: c(1000), from: d("2026-09-25") };
  const day = d("2026-10-30");
  const parts = (spendings: { potId: number; day: number; amount: number }[], topUps: { potId: number; day: number; amount: number }[] = [], p: object = {}) =>
    overspendings([{ ...pot, ...p }], spendings, salary, day, topUps).map((part) => [isoDay(part.spending.day), part.amount]);

  test("the pot pays in order of payment until it is empty, a new termijn starts from 0", () => {
    expect(
      parts([
        { potId: 1, day: d("2026-10-03"), amount: 700 },
        { potId: 1, day: d("2026-10-01"), amount: 800 },
        { potId: 1, day: d("2026-10-04"), amount: 100 },
        { potId: 1, day: d("2026-10-26"), amount: 1200 },
      ]),
    ).toEqual([["2026-10-03", 500], ["2026-10-04", 100], ["2026-10-26", 200]]);
  });

  test("savings carry over; top-ups and money back of the termijn pay too", () => {
    expect(parts([{ potId: 1, day: d("2026-10-26"), amount: 2100 }])).toEqual([["2026-10-26", 100]]);
    const spendings = [{ potId: 1, day: d("2026-10-01"), amount: 1500 }, { potId: 1, day: d("2026-10-02"), amount: -200 }];
    expect(parts(spendings)).toEqual([["2026-10-01", 300]]);
    expect(parts(spendings, [{ potId: 1, day: d("2026-10-05"), amount: 300 }])).toEqual([]);
    expect(parts(spendings, [{ potId: 1, day: d("2026-10-25"), amount: 300 }])).toEqual([["2026-10-01", 300]]);
  });

  test("not for a running or paused pot, nor history", () => {
    const spendings = [{ potId: 1, day: d("2026-10-01"), amount: 1500 }];
    expect(parts(spendings, [], { kind: "running" })).toEqual([]);
    expect(parts(spendings, [], { paused: true })).toEqual([]);
    expect(parts([{ potId: 1, day: d("2026-09-01"), amount: 1500 }])).toEqual([]);
  });
});

describe("toWithdraw", () => {
  const saving = new Map([
    [1, "2026-08-01"],
    [2, "2026-08-01"],
  ]);
  test("saving-pot spendings minus withdrawals; spendings without a pot don't count", () => {
    const spendings = [
      { potId: 1, date: "2026-09-01", amount: 3500 },
      { potId: 2, date: "2026-09-01", amount: 1000 },
      { potId: null, date: "2026-09-01", amount: 9999 },
    ];
    expect(toWithdraw(spendings, [], saving)).toBe(4500);
    expect(toWithdraw(spendings, [{ amount: 3500 }], saving)).toBe(1000);
    expect(toWithdraw(spendings, [{ amount: 5000 }], saving)).toBe(-500);
  });
  test("running-pot spendings don't count", () => {
    const pots = [
      { id: 1, kind: "saving" as const, from: "2026-08-01" },
      { id: 2, from: "2026-08-01" },
      { id: 3, kind: "running" as const, from: "2026-08-01" },
    ];
    expect([...savingPotStarts(pots).keys()]).toEqual([1, 2]);
    const spendings = [
      { potId: 1, date: "2026-09-01", amount: 3500 },
      { potId: 3, date: "2026-09-01", amount: 1000 },
    ];
    expect(toWithdraw(spendings, [], savingPotStarts(pots))).toBe(3500);
  });
  test("history (paid before the pot's from) never went through the buffer", () => {
    const spendings = [
      { potId: 1, date: "2026-07-31", amount: 9000 },
      { potId: 1, date: "2026-08-01", amount: 1000 },
    ];
    expect(toWithdraw(spendings, [], saving)).toBe(1000);
  });
});

describe("withoutPot", () => {
  const spendings = [
    { id: 1, potId: null, date: "2026-09-30" },
    { id: 2, potId: null, date: "2026-10-01" },
    { id: 3, potId: 4, date: "2026-10-02" },
    { id: 4, potId: null, date: "2026-10-03" },
  ];
  test("no pot, paid on or after potsFrom", () => {
    expect(withoutPot(spendings, "2026-10-01").map((s) => s.id)).toEqual([2, 4]);
  });
  test("none without potsFrom", () => {
    expect(withoutPot(spendings, null)).toEqual([]);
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

  test("per termijn uses the amount of the termijn of the day", () => {
    expect(potsPerTerm([raised], salary, d("2026-10-24"))).toBe(2000);
    expect(potsPerTerm([raised], salary, d("2026-10-25"))).toBe(3000);
  });
});

/** 2026-10-25 (a Sunday) through 2026-11-24 (a Tuesday): 31 days. */
const term = { start: d("2026-10-25"), end: d("2026-11-24") };
const uitgaan = { id: 2, kind: "running" as const, amounts: c(31000), from: d("2026-08-01") };
const weekRows = (weeks: { start: number; end: number; budget: number; spent: number; available: number }[]) =>
  weeks.map((w) => [isoDay(w.start), isoDay(w.end), w.budget, w.spent, w.available]);

describe("termWeeks", () => {
  test("Monday–Sunday weeks cut to the termijn: the edge weeks are partial", () => {
    expect(termWeeks(term).map((w) => [isoDay(w.start), isoDay(w.end)])).toEqual([
      ["2026-10-25", "2026-10-25"],
      ["2026-10-26", "2026-11-01"],
      ["2026-11-02", "2026-11-08"],
      ["2026-11-09", "2026-11-15"],
      ["2026-11-16", "2026-11-22"],
      ["2026-11-23", "2026-11-24"],
    ]);
  });
  test("a termijn starting on a Monday has no partial first week", () => {
    const weeks = termWeeks({ start: d("2026-11-02"), end: d("2026-11-15") });
    expect(weeks.map((w) => [isoDay(w.start), isoDay(w.end)])).toEqual([
      ["2026-11-02", "2026-11-08"],
      ["2026-11-09", "2026-11-15"],
    ]);
  });
});

describe("potWeeks", () => {
  test("budget pro rata by days inside the termijn; rounded weeks add up to the termijn budget", () => {
    const weeks = potWeeks(term, 10000, []);
    expect(weeks.map((w) => w.budget)).toEqual([323, 2258, 2258, 2258, 2258, 645]);
    expect(weeks.reduce((sum, w) => sum + w.budget, 0)).toBe(10000);
  });
  test("rolls over: a skipped week leaves room for two nights out the next", () => {
    const weeks = potWeeks(term, 31000, [
      { day: d("2026-10-27"), amount: 5000 },
      { day: d("2026-11-12"), amount: 6000 },
      { day: d("2026-11-14"), amount: 6000 },
    ]);
    expect(weeks.map((w) => [w.budget, w.spent, w.difference, w.available])).toEqual([
      [1000, 0, 1000, 1000],
      [7000, 5000, 2000, 3000],
      [7000, 0, 7000, 10000],
      [7000, 12000, -5000, 5000],
      [7000, 0, 7000, 12000],
      [2000, 0, 2000, 14000],
    ]);
  });
  test("overspending shows as negative available", () => {
    expect(potWeeks(term, 31000, [{ day: d("2026-10-25"), amount: 2500 }])[0]).toMatchObject({ available: -1500 });
  });
});

describe("planned vs actual per termijn", () => {
  const today = d("2026-11-10");
  const outingSpending = { potId: 2, day: d("2026-10-30"), paid: d("2026-10-20"), amount: 4000 };

  test("running: spendings count on their counting day, not on the payment date", () => {
    const summary = potSummary(uitgaan, [outingSpending], salary, today);
    expect(summary.current).toMatchObject({ contributed: 31000, spent: 4000, difference: 27000, balance: 27000 });
    expect(summary.perTerm.find((t) => t.start === d("2026-09-25"))).toMatchObject({ spent: 0 });
    expect(summary.balance).toBe(27000);
    expect(weekRows(summary.current.weeks)[1]).toEqual(["2026-10-26", "2026-11-01", 7000, 4000, 4000]);
  });

  test("running: resets every termijn; an overspent termijn carries nothing over", () => {
    const summary = potSummary(uitgaan, [{ potId: 2, day: d("2026-10-10"), amount: 40000 }], salary, today);
    expect(summary.perTerm.find((t) => t.start === d("2026-09-25"))).toMatchObject({ difference: -9000, balance: -9000 });
    expect(summary.current).toMatchObject({ spent: 0, balance: 31000 });
    expect(summary.current.weeks[0]).toMatchObject({ available: 1000 });
  });

  test("a spending paid already for an outing in a later termijn is prepaid, not spent this termijn", () => {
    const ticket = { potId: 2, day: d("2026-12-05"), paid: d("2026-11-01"), amount: 3500 };
    const summary = potSummary(uitgaan, [ticket], salary, today);
    expect(summary).toMatchObject({ spent: 3500, prepaid: 3500, balance: 31000 });
    const later = potTerm(uitgaan, [ticket], salary, today, { start: d("2026-11-25"), end: d("2026-12-24") });
    expect(later).toMatchObject({ contributed: 31000, spent: 3500, balance: 27500 });
    expect(later.weeks.find((w) => w.start === d("2026-11-30"))).toMatchObject({ spent: 3500 });
  });

  test("saving: a ticket for a later outing comes off in the termijn it was paid in", () => {
    const sparen = { ...uitgaan, kind: "saving" as const, from: d("2026-10-25") };
    const ticket = { potId: 2, day: d("2026-12-05"), paid: d("2026-11-01"), amount: 3500 };
    const summary = potSummary(sparen, [ticket], salary, today);
    expect(summary).toMatchObject({ spent: 3500, prepaid: 0, balance: 27500 });
    expect(summary.current).toMatchObject({ contributed: 31000, spent: 3500, balance: 27500 });
    const later = potTerm(sparen, [ticket], salary, today, { start: d("2026-11-25"), end: d("2026-12-24") });
    expect(later).toMatchObject({ contributed: 31000, spent: 0, balance: 58500 });
  });

  test("spendings not paid yet by today don't count", () => {
    const future = { potId: 2, day: d("2026-11-12"), paid: d("2026-11-12"), amount: 1000 };
    expect(potSummary(uitgaan, [future], salary, today).current.spent).toBe(0);
  });

  test("a mid-termijn amount change counts from the next termijn; this termijn's weeks stay", () => {
    const changed = { ...uitgaan, amounts: [{ from: null, amount: 31000 }, { from: d("2026-11-01"), amount: 15000 }] };
    const now = potSummary(changed, [], salary, today).current;
    expect(now).toEqual(potSummary(uitgaan, [], salary, today).current);
    const next = potTerm(changed, [], salary, today, { start: d("2026-11-25"), end: d("2026-12-24") });
    expect(next.contributed).toBe(15000);
    expect(next.weeks.reduce((sum, w) => sum + w.budget, 0)).toBe(15000);
  });

  test("saving: contributed, topped up, spent and the balance carried per termijn; Over pays a shortage", () => {
    const vakantie = { id: 3, amounts: c(5000), from: d("2026-08-25") };
    const summary = potSummary(
      vakantie,
      [{ potId: 3, day: d("2026-09-30"), amount: 18000 }],
      salary,
      today,
      [{ potId: 3, day: d("2026-10-26"), amount: 2000 }],
    );
    expect(summary.perTerm.map((t) => [isoDay(t.start), t.contributed, t.toppedUp, t.spent, t.difference, t.balance])).toEqual([
      ["2026-08-25", 5000, 0, 0, 5000, 5000],
      ["2026-09-25", 5000, 0, 18000, -13000, 0],
      ["2026-10-25", 5000, 2000, 0, 7000, 7000],
    ]);
    expect(summary).toMatchObject({ balance: 7000, fromLeftover: 8000 });
    expect(summary.current.weeks).toEqual([]);
  });

  test("a later termijn of a saving pot projects its planned contribution", () => {
    const vakantie = { id: 3, amounts: c(5000), from: d("2026-10-25") };
    const next = potTerm(vakantie, [], salary, today, { start: d("2026-11-25"), end: d("2026-12-24") });
    expect(next).toMatchObject({ contributed: 5000, balance: 10000 });
  });

  test("a pot starting later in the current termijn has no budget there yet", () => {
    const starting = { ...uitgaan, from: d("2026-11-20") };
    expect(potSummary(starting, [], salary, today).current).toMatchObject({ contributed: 0, balance: 0 });
  });
});

describe("termShare / potSchedule", () => {
  const term = { start: d("2026-12-24"), end: d("2027-01-23") };
  test("share of the termijn through today, 0 before and 1 after", () => {
    expect(termShare(term, d("2027-01-08"))).toBeCloseTo(16 / 31);
    expect(termShare(term, d("2026-12-01"))).toBe(0);
    expect(termShare(term, d("2027-02-01"))).toBe(1);
  });
  test("what should be spent by today and how far under it", () => {
    expect(potSchedule(10000, 3800, term, d("2027-01-08"))).toEqual({ scheduled: 5161, difference: 1361 });
    expect(potSchedule(14000, 7400, term, d("2027-01-08")).difference).toBe(7226 - 7400);
  });
});

describe("suggestPot", () => {
  const history = [
    { id: 1, date: "2026-10-01", counterpartyId: 7, potId: 2 },
    { id: 2, date: "2026-10-05", counterpartyId: 7, potId: 3 },
    { id: 3, date: "2026-10-06", counterpartyId: 8, potId: 2 },
    { id: 4, date: "2026-10-07", counterpartyId: 7, potId: null },
  ];
  test("the latest pot at the same counterparty", () => {
    expect(suggestPot({ id: 4, counterpartyId: 7 }, history, new Set([2, 3]))).toBe(3);
  });
  test("skips pots that are gone; null without a counterparty or history", () => {
    expect(suggestPot({ id: 4, counterpartyId: 7 }, history, new Set([2]))).toBe(2);
    expect(suggestPot({ id: 9, counterpartyId: null }, history, new Set([2, 3]))).toBeNull();
    expect(suggestPot({ id: 9, counterpartyId: 99 }, history, new Set([2, 3]))).toBeNull();
  });
});
