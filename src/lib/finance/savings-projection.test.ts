import { describe, expect, test } from "bun:test";
import { isoDay, parseDay } from "./dates";
import { balanceAt, PROJECTION_HISTORY_MONTHS, projectSavings } from "./savings-projection";
import type { SavingsAccountDto } from "./schemas";

const transfer = (date: string, amount: number, time: string | null = null) => ({
  id: 1,
  savingsAccountId: 1,
  date,
  time,
  amount,
  description: "Overboeking",
  note: null,
});

const account = (fields: Partial<SavingsAccountDto> & Pick<SavingsAccountDto, "id" | "name">): SavingsAccountDto => ({
  iban: null,
  until: null,
  withdrawals: [],
  scenarioIds: null,
  note: null,
  balance: null,
  transfers: [],
  ...fields,
});

describe("savings projection", () => {
  const today = parseDay("2026-03-15");
  const spaar = {
    account: account({
      id: 1,
      name: "Spaarrekening",
      until: "2026-06",
      withdrawals: [{ name: "Laptop", amount: 300, date: "2026-05-10" }],
      transfers: [transfer("2026-02-05", -200), transfer("2026-03-01", 100)],
    }),
    checkpoints: [{ amount: 1000, date: "2026-01-10", time: null }],
  };
  const buffer = {
    account: account({
      id: 2,
      name: "Buffer",
      until: "2026-06",
      scenarioIds: [2],
      withdrawals: [{ name: "Fee", amount: 50, date: "2026-04-01" }],
      transfers: [transfer("2026-02-20", -100)],
    }),
    checkpoints: [{ amount: 500, date: "2026-03-01", time: null }],
  };
  const values = (points: { value: number }[]) => points.map((p) => p.value);

  test("balance at a day: forward from the last checkpoint, back from the first one before it", () => {
    const checkpoints = [{ amount: 500, date: "2026-03-01", time: "12:00" }];
    const transfers = [transfer("2026-02-20", -100), transfer("2026-03-01", 20, "13:00"), transfer("2026-03-02", 30)];
    expect(balanceAt(checkpoints, transfers, parseDay("2026-02-19"))).toBe(40000);
    expect(balanceAt(checkpoints, transfers, parseDay("2026-02-20"))).toBe(50000);
    expect(balanceAt(checkpoints, transfers, parseDay("2026-03-01"))).toBe(48000);
    expect(balanceAt(checkpoints, transfers, parseDay("2026-03-05"))).toBe(45000);
    expect(balanceAt([], transfers, parseDay("2026-03-05"))).toBeNull();
  });

  test("real month ends and today, then the spread of a counting account and every planned withdrawal", () => {
    const projection = projectSavings([spaar, buffer], { id: 1, startDate: null }, today);
    expect(projection.days.map(isoDay)).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-15",
      "2026-03-31",
      "2026-04-30",
      "2026-05-31",
      "2026-06-30",
    ]);
    const [own, other] = projection.lines;
    expect(own.counts).toBe(true);
    // 1100 now, 300 reserved: 800 over April–June = 266.66 a month.
    expect(values(own.points)).toEqual([100000, 120000, 110000, 110000, 83334, 26668, 2]);
    expect(own.points.map((p) => p.projected)).toEqual([false, false, false, true, true, true, true]);
    // Not in this scenario: flat apart from its own withdrawal.
    expect(other.counts).toBe(false);
    expect(values(other.points)).toEqual([40000, 50000, 50000, 50000, 45000, 45000, 45000]);
    expect(values(projection.total)).toEqual([140000, 170000, 160000, 160000, 128334, 71668, 45002]);
  });

  test("a scenario starting later keeps the account flat until its first whole month", () => {
    const projection = projectSavings([spaar], { id: 1, startDate: "2026-05-01" }, today);
    expect(values(projection.lines[0].points)).toEqual([100000, 120000, 110000, 110000, 110000, 40000, 0]);
  });

  test("accounts without checkpoints are left out; the past is capped", () => {
    const empty = { account: account({ id: 3, name: "Leeg", until: "2027-12" }), checkpoints: [] };
    expect(projectSavings([empty], { id: 1, startDate: null }, today).days).toEqual([]);
    const old = { ...spaar, checkpoints: [{ amount: 1000, date: "2020-01-01", time: null }] };
    const projection = projectSavings([old, empty], { id: 1, startDate: null }, today);
    expect(projection.lines.map((l) => l.name)).toEqual(["Spaarrekening"]);
    expect(isoDay(projection.days[0])).toBe("2024-03-31");
    expect(projection.days.filter((d) => d < today)).toHaveLength(PROJECTION_HISTORY_MONTHS);
  });
});
