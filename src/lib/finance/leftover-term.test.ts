import { describe, expect, test } from "bun:test";
import type { Change } from "./balances";
import { parseDay as d } from "./dates";
import { leftoverReasons, leftoverTerm, termFlows } from "./leftover-term";

describe("leftoverTerm", () => {
  test("the planned amount minus what was used, whatever the account holds", () => {
    const pots = [{ potId: 1, balance: 10000 }];
    expect(leftoverTerm({ planned: 7000, funds: 15000, pots, used: 2000 })).toEqual({
      available: 7000,
      balance: 5000,
      difference: 0,
      covered: 5000,
      shortfall: 0,
      overspent: [],
    });
    expect(leftoverTerm({ planned: 7000, funds: 12000, pots, used: 2000 })).toMatchObject({ balance: 5000, difference: -3000, covered: 2000, shortfall: 0 });
    expect(leftoverTerm({ planned: 7000, funds: 16000, pots, used: 2000 })).toMatchObject({ balance: 5000, difference: 1000, covered: 6000 });
  });

  test("an overspent pot is its own shortage, not Over's", () => {
    const pots = [
      { potId: 1, balance: 10000 },
      { potId: 2, balance: -1000 },
      { potId: 3, balance: -2000 },
    ];
    const result = leftoverTerm({ planned: 2000, funds: 6500, pots, used: 1500 });
    expect(result).toEqual({ available: 2000, balance: 500, difference: -1000, covered: 0, shortfall: 3500, overspent: [{ potId: 3, amount: 2000 }, { potId: 2, amount: 1000 }] });
    expect(10000 - 6500).toBe(result.shortfall);
  });

  test("the account covers the pots before Over", () => {
    const pots = [{ potId: 1, balance: 5000 }, { potId: 2, balance: -1000 }];
    expect(leftoverTerm({ planned: 1000, funds: 4400, pots, used: 0 })).toMatchObject({ balance: 1000, covered: 0, shortfall: 600 });
    expect(leftoverTerm({ planned: 1000, funds: 5500, pots, used: 0 })).toMatchObject({ balance: 1000, covered: 500, shortfall: 0 });
  });
});

describe("termFlows", () => {
  const term = { start: d("2026-09-25"), end: d("2026-10-24") };
  const change = (kind: Change["kind"], day: string, amount: number, planned?: string): Change => ({
    day: d(day),
    time: null,
    name: kind,
    amount,
    kind,
    ...(planned ? { plan: { day: d(planned), amount, real: amount } } : {}),
  });
  const none = { changes: [], additions: [], deductions: [], toPay: [], toFixed: 0, toBuffer: 0 };

  test("an occurrence counts in the termijn of its planned day", () => {
    const changes = [
      change("income", "2026-09-23", 50000, "2026-09-25"),
      change("income", "2026-10-23", 50000, "2026-10-25"),
      change("transfer", "2026-09-26", -12000),
      change("toBuffer", "2026-09-26", -3000),
    ];
    expect(termFlows(term, { ...none, changes })).toEqual({ income: 50000, fixed: 12000, buffer: 3000 });
  });

  test("a refund cancels its payment, also across the termijn's edge or while unpaid", () => {
    const changes = [
      change("refund", "2026-09-24", 2000),
      change("expense", "2026-09-25", -2000),
      change("refund", "2026-10-10", 3000, "2026-10-10"),
      change("refund", "2026-10-24", 4000),
    ];
    const toPay = [{ name: "Telefoon", day: d("2026-10-11"), amount: 3000 }, { name: "Sport", day: d("2026-10-25"), amount: 4000 }];
    expect(termFlows(term, { ...none, changes, toPay }).fixed).toBe(0);
  });

  test("what is still planned or missing counts too", () => {
    const additions = [{ day: d("2026-10-20"), name: "Toeslag", amount: 1000, kind: "income" as const }];
    const deductions = [
      { day: d("2026-10-21"), name: "Vast", amount: 600, kind: "transfer" as const },
      { day: d("2026-10-21"), name: "Buffer", amount: 200, kind: "buffer" as const },
    ];
    expect(termFlows(term, { ...none, additions, deductions, toFixed: 50, toBuffer: 30 })).toEqual({ income: 1000, fixed: 650, buffer: 230 });
  });
});

test("leftoverReasons: add up to the difference, zero ones left out", () => {
  const reasons = leftoverReasons({
    difference: -1000,
    plan: { income: 50000, fixed: 30000, pots: 15000 },
    flows: { income: 50000, fixed: 33000, buffer: 5000 },
    running: 10000,
    oneOff: 2500,
    savings: 0,
    cash: -1000,
    otherTerm: 0,
  });
  expect(reasons).toEqual([
    { reason: "fixed", amount: -3000 },
    { reason: "oneOff", amount: 2500 },
    { reason: "cash", amount: -1000 },
    { reason: "start", amount: 500 },
  ]);
});
