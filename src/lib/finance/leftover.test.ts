import { describe, expect, test } from "bun:test";
import { constantAmount as c } from "./amounts";
import { parseDay } from "./dates";
import { earlyIncomes, leftoverToSave, refundedToPay, runningReserves } from "./leftover";
import type { Cycle } from "./schemas";

const d = parseDay;
/** Termijnen from the 25th through the 24th. */
const salary: Cycle = { type: "monthly", day: 25 };
const boodschappen = { id: 1, kind: "running" as const, amounts: c(14000), from: d("2026-08-25") };
const vakantie = { id: 2, kind: "saving" as const, amounts: c(2000), from: d("2026-08-25") };
const today = d("2026-10-10");

describe("runningReserves", () => {
  test("budget of the current termijn minus its spendings; saving pots hold nothing here", () => {
    const spendings = [
      { potId: 1, day: d("2026-10-01"), amount: 4000 },
      // Previous termijn.
      { potId: 1, day: d("2026-09-20"), amount: 9000 },
      { potId: 2, day: d("2026-10-01"), amount: 500 },
    ];
    expect(runningReserves([boodschappen, vakantie], spendings, salary, today)).toEqual([{ potId: 1, amount: 10000 }]);
  });

  test("an overspent pot holds 0 and is left out", () => {
    const spendings = [{ potId: 1, day: d("2026-10-01"), amount: 20000 }];
    expect(runningReserves([boodschappen], spendings, salary, today)).toEqual([]);
  });

  test("a ticket paid last termijn for an outing in this one counts here", () => {
    const spendings = [{ potId: 1, day: d("2026-10-02"), paid: d("2026-09-20"), amount: 2000 }];
    expect(runningReserves([boodschappen], spendings, salary, today)).toEqual([{ potId: 1, amount: 12000 }]);
  });
});

describe("refundedToPay", () => {
  const input = {
    incomes: [],
    transfers: [],
    expenses: [{ id: 1, name: "Telefoon", amounts: c(2000), cycle: { type: "monthly" as const, day: 11 }, account: "current" as const }],
  };
  const due = d("2026-10-11");
  const refund = (day: string) => ({ day: d(day), amount: 2000, name: "Telefoon", link: { kind: "refund" as const, expenseId: 1, day: due - 1 } });
  const payment = (day: string, amount = -2000) => ({ day: d(day), amount, name: "Telefoon", link: { kind: "expense" as const, expenseId: 1, day: due } });
  const at = (day: string, time: string | null = null) => ({ day: d(day), time });
  const open = [{ expenseId: 1, name: "Telefoon", day: due, amount: 2000 }];

  test("without lines: from the refund day until the due day", () => {
    expect(refundedToPay(input, [], at("2026-10-09"))).toEqual([]);
    expect(refundedToPay(input, [], at("2026-10-10"))).toEqual(open);
    expect(refundedToPay(input, [], at("2026-10-11", "06:00"))).toEqual(open);
    expect(refundedToPay(input, [], at("2026-10-11"))).toEqual([]);
  });

  test("booked lines win: a late payment stays open, a paid or reversed one follows the lines", () => {
    expect(refundedToPay(input, [refund("2026-10-10")], at("2026-10-13"))).toEqual(open);
    expect(refundedToPay(input, [refund("2026-10-10"), payment("2026-10-13")], at("2026-10-12"))).toEqual(open);
    expect(refundedToPay(input, [refund("2026-10-10"), payment("2026-10-13")], at("2026-10-13"))).toEqual([]);
    expect(refundedToPay(input, [refund("2026-10-10"), payment("2026-10-11"), payment("2026-10-12", 2000)], at("2026-10-13"))).toEqual(open);
    expect(refundedToPay(input, [refund("2026-10-12")], at("2026-10-10"))).toEqual([]);
    expect(refundedToPay(input, [refund("2026-10-10")], at("2026-11-05"))).toEqual([]);
  });
});

test("earlyIncomes: booked by the balance, planned after it", () => {
  const line = (paid: string, planned: string) => ({ day: d(paid), amount: 50000, name: "Salaris", link: { kind: "income" as const, incomeId: 1, day: d(planned) } });
  expect(earlyIncomes([line("2026-10-23", "2026-10-25"), line("2026-09-25", "2026-09-25")], d("2026-10-23"))).toEqual([
    { incomeId: 1, name: "Salaris", day: d("2026-10-25"), amount: 50000 },
  ]);
  expect(earlyIncomes([line("2026-10-23", "2026-10-25")], d("2026-10-22"))).toEqual([]);
  expect(earlyIncomes([line("2026-10-23", "2026-10-25")], d("2026-10-25"))).toEqual([]);
});

test("leftoverToSave: only what an earlier termijn left", () => {
  const term = { toDivide: 1000, extra: 0, withoutPot: 0 };
  expect(leftoverToSave(1000, term)).toBe(0);
  expect(leftoverToSave(3500, term)).toBe(2500);
  expect(leftoverToSave(3100, { ...term, withoutPot: 400 })).toBe(2500);
  expect(leftoverToSave(4000, { ...term, extra: 3000 })).toBe(0);
  expect(leftoverToSave(-500, term)).toBe(0);
});
