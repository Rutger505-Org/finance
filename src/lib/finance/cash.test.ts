import { describe, expect, test } from "bun:test";
import { cashBalanceAt, cashTimeline, type CashMovementInput, type CashSpendingInput } from "./cash";

const movement = (
  id: number,
  date: string,
  time: string | null,
  kind: CashMovementInput["kind"],
  amount: number,
): CashMovementInput => ({ id, date, time, kind, amount, description: kind });
const spent = (id: number, date: string, time: string | null, amount: number): CashSpendingInput => ({
  id,
  date,
  time,
  amount,
  description: "Markt",
});

describe("cashBalanceAt", () => {
  test("nothing is 0", () => {
    expect(cashBalanceAt([], [])).toBe(0);
  });

  test("without a set: withdrawals minus spendings from 0", () => {
    expect(cashBalanceAt([movement(1, "2026-01-02", null, "withdrawal", 5000)], [spent(1, "2026-01-03", null, 1250)])).toBe(3750);
  });

  test("a deposit subtracts its positive amount", () => {
    const movements = [movement(1, "2026-01-02", null, "withdrawal", 2000), movement(2, "2026-01-03", null, "deposit", 2000)];
    expect(cashBalanceAt(movements, [])).toBe(0);
    expect(cashBalanceAt(movements, [], { date: "2026-01-02" })).toBe(2000);
  });

  test("same moment: set, withdrawal, deposit, spending", () => {
    const movements = [
      movement(1, "2026-01-05", null, "deposit", 500),
      movement(2, "2026-01-05", null, "withdrawal", 1000),
      movement(3, "2026-01-05", null, "set", 2000),
    ];
    const timeline = cashTimeline(movements, [spent(1, "2026-01-05", null, 300)]);
    expect(timeline.map((e) => [e.type === "movement" ? e.kind : e.type, e.change, e.balance])).toEqual([
      ["set", 2000, 2000],
      ["withdrawal", 1000, 3000],
      ["deposit", -500, 2500],
      ["spending", -300, 2200],
    ]);
  });

  test("a negative spending adds", () => {
    expect(cashBalanceAt([], [spent(1, "2026-01-03", null, -500)])).toBe(500);
  });

  test("the latest set resets, only what comes after it counts", () => {
    const movements = [
      movement(1, "2026-01-01", null, "withdrawal", 5000),
      movement(2, "2026-01-05", null, "set", 2000),
      movement(3, "2026-01-06", "10:00", "withdrawal", 1000),
    ];
    const spendings = [spent(1, "2026-01-02", null, 4000), spent(2, "2026-01-07", null, 300)];
    expect(cashBalanceAt(movements, spendings)).toBe(2700);
    expect(cashBalanceAt(movements, spendings, { date: "2026-01-05" })).toBe(2000);
    expect(cashBalanceAt(movements, spendings, { date: "2026-01-06", time: "09:59" })).toBe(2000);
    expect(cashBalanceAt(movements, spendings, { date: "2026-01-06", time: "10:00" })).toBe(3000);
    expect(cashBalanceAt(movements, spendings, { date: "2026-01-02" })).toBe(1000);
  });

  test("same day without times: the set comes first", () => {
    expect(cashBalanceAt([movement(1, "2026-01-05", null, "set", 2000)], [spent(1, "2026-01-05", null, 500)])).toBe(1500);
  });

  test("a set later that day overrides a spending without a time", () => {
    expect(cashBalanceAt([movement(1, "2026-01-05", "18:00", "set", 2000)], [spent(1, "2026-01-05", null, 500)])).toBe(2000);
  });

  test("timed spending before a timed set doesn't count", () => {
    expect(cashBalanceAt([movement(1, "2026-01-05", "12:00", "set", 2000)], [spent(1, "2026-01-05", "11:00", 500)])).toBe(2000);
  });
});

describe("cashTimeline", () => {
  test("chronological with change and running balance; a set's change is the correction", () => {
    const timeline = cashTimeline(
      [movement(1, "2026-01-01", null, "withdrawal", 5000), movement(2, "2026-01-03", null, "set", 3000)],
      [spent(1, "2026-01-02", "12:00", 1500), spent(2, "2026-01-03", null, 200)],
    );
    expect(timeline.map((e) => [e.type, e.id, e.change, e.balance])).toEqual([
      ["movement", 1, 5000, 5000],
      ["spending", 1, -1500, 3500],
      ["movement", 2, -500, 3000],
      ["spending", 2, -200, 2800],
    ]);
  });
});
