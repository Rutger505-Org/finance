import { expect, test } from "bun:test";
import { settleCandidates } from "./debts";

test("settle candidates: money out since the debt, closest amount that covers it first", () => {
  const spending = (id: number, date: string, amount: number) => ({ id, date, amount });
  const ids = settleCandidates({ date: "2026-10-20", amount: 10 }, [
    spending(1, "2026-10-19", 10),
    spending(2, "2026-10-21", 9.5),
    spending(3, "2026-10-21", 25),
    spending(4, "2026-10-22", 10),
    spending(5, "2026-10-22", -10),
  ]).map((s) => s.id);
  expect(ids).toEqual([4, 3, 2]);
});
