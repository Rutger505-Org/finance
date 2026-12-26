import { describe, expect, test } from "bun:test";
import { constantAmount as c } from "./amounts";
import { parseDay } from "./dates";
import { runningReserves } from "./leftover";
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
