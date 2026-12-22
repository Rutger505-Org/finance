import { describe, expect, test } from "bun:test";
import { constantAmount as c } from "./amounts";
import { occurrencesIn, potsThisTerm, termBudget, termNet } from "./budget";
import { parseDay } from "./dates";
import type { Cycle } from "./schemas";

const d = parseDay;
const today = d("2026-10-30");
const monthly = (day: number): Cycle => ({ type: "monthly", day });
const salary = monthly(25);
const incomes = [{ amounts: c(500), cycle: salary }];
const expenses = [
  { amounts: c(20), cycle: monthly(5) },
  { amounts: c(120), cycle: { type: "yearly", month: 1, day: 1 } as Cycle },
];

describe("termBudget", () => {
  test("incomes − fixed costs − pots = to divide; running and saving pots apart", () => {
    const budget = termBudget(
      {
        incomes,
        expenses,
        pots: [
          { kind: "running", amounts: c(200) },
          { kind: "saving", amounts: c(30) },
          { amounts: c(20) },
        ],
        savingsPerMonth: null,
      },
      salary,
      today,
    );
    expect(budget).toEqual({
      incomes: 500,
      fixedCosts: 30,
      pots: { running: 200, saving: 50, total: 250 },
      toDivide: 220,
      savings: null,
      spendable: 220,
    });
  });

  test("more divided than comes in: negative", () => {
    const budget = termBudget({ incomes, expenses: [], pots: [{ kind: "running", amounts: c(600) }], savingsPerMonth: null }, salary, today);
    expect(budget.toDivide).toBe(-100);
  });

  test("savings are added per termijn", () => {
    const budget = termBudget({ incomes, expenses: [], pots: [], savingsPerMonth: 50 }, salary, today);
    expect(budget.savings).toBe(50);
    expect(budget.spendable).toBe(550);
  });

  test("a four-weekly main income: monthly amounts scaled to its termijn", () => {
    const fourWeekly: Cycle = { type: "interval", days: 28, anchor: "2026-10-23" };
    const terms = 365.2425 / 28;
    const budget = termBudget(
      { incomes: [{ amounts: c(500), cycle: fourWeekly }], expenses: [{ amounts: c(20), cycle: monthly(5) }], pots: [], savingsPerMonth: 13 },
      fourWeekly,
      today,
    );
    expect(budget.incomes).toBeCloseTo(500, 6);
    expect(budget.fixedCosts).toBeCloseTo((20 * 12) / terms, 6);
    expect(budget.savings).toBeCloseTo((13 * 12) / terms, 6);
  });

  test("pots at the amount of the termijn's first day; ended items count 0, future ones already count", () => {
    const raised = [{ from: null, amount: 200 }, { from: d("2026-10-26"), amount: 250 }];
    const budget = termBudget(
      {
        incomes,
        expenses: [
          { amounts: c(20), cycle: monthly(5), until: d("2026-10-29") },
          { amounts: c(10), cycle: monthly(5), from: d("2027-01-01") },
        ],
        pots: [
          { kind: "running", amounts: raised },
          { kind: "saving", amounts: c(40), until: d("2026-10-29") },
        ],
        savingsPerMonth: null,
      },
      salary,
      today,
    );
    expect(budget.fixedCosts).toBe(10);
    expect(budget.pots).toEqual({ running: 200, saving: 0, total: 200 });
    expect(termBudget({ incomes, expenses: [], pots: [{ amounts: raised }], savingsPerMonth: null }, salary, d("2026-11-25")).pots.total).toBe(250);
  });
});

describe("potsThisTerm", () => {
  test("amount valid on the termijn's first day; ended pots 0", () => {
    const pots = [
      { amounts: [{ from: null, amount: 100 }, { from: d("2026-10-27"), amount: 150 }] },
      { amounts: c(30), until: d("2026-10-01") },
    ];
    // Termijn of 30 okt starts on 25 okt: the change from 27 okt counts from the next termijn.
    expect(potsThisTerm(pots, salary, today)).toEqual([100, 0]);
  });
});

describe("termNet", () => {
  const period = { start: d("2026-10-25"), end: d("2026-11-24") };

  test("planned occurrences of the termijn + one-off − fixed costs − spent", () => {
    const net = termNet({ incomes, expenses, oneOffIncomes: 15, spent: 300 }, period);
    // Telefoon on 5 nov; the yearly one (1 jan) is not in this termijn.
    expect(net).toEqual({ incomes: 500, oneOffIncomes: 15, fixedCosts: 20, spent: 300, net: 195 });
  });

  test("each occurrence at its own amount and within its bounds", () => {
    const changing = [{ amounts: [{ from: null, amount: 20 }, { from: d("2026-11-01"), amount: 25 }], cycle: monthly(5) }];
    expect(occurrencesIn(changing[0], period)).toBe(25);
    const ended = { amounts: c(20), cycle: monthly(5), until: d("2026-11-04") };
    expect(occurrencesIn(ended, period)).toBe(0);
    expect(termNet({ incomes: [], expenses: changing, oneOffIncomes: 0, spent: 0 }, period).net).toBe(-25);
  });
});
