import { describe, expect, test } from "bun:test";
import { isValidIban } from "./schemas";
import { countingDate, inCountingRange, outingDates, totalsBy } from "./spending";

describe("spending", () => {
  test("totals per category, largest first, refunds subtract", () => {
    const lines = [
      { amount: 1300, categoryId: 2, outingId: null },
      { amount: 1200, categoryId: 1, outingId: 7 },
      { amount: 500, categoryId: 1, outingId: 7 },
      { amount: -300, categoryId: 1, outingId: 7 },
      { amount: 400, categoryId: null, outingId: null },
    ];
    expect(totalsBy(lines, "categoryId")).toEqual([
      { id: 1, amount: 1400, count: 3 },
      { id: 2, amount: 1300, count: 1 },
      { id: null, amount: 400, count: 1 },
    ]);
    expect(totalsBy(lines, "outingId").find((t) => t.id === 7)).toEqual({ id: 7, amount: 1400, count: 3 });
  });

  test("iban checksum", () => {
    expect(isValidIban("NL91ABNA0417164300")).toBe(true);
    expect(isValidIban("NL91ABNA0417164301")).toBe(false);
  });

  test("per outing goes by the outing date, not the payment date", () => {
    const outings = [
      { id: 1, date: "2026-01-30" },
      { id: 2, date: null },
    ];
    const lines = [
      { date: "2026-01-30", amount: 4000, outingId: 1 },
      { date: "2026-02-03", amount: -1500, outingId: 1 },
      { date: "2026-02-03", amount: 700, outingId: null },
      { date: "2026-02-04", amount: 300, outingId: 2 },
      { date: "2026-01-29", amount: 900, outingId: 2 },
    ];
    const first = { from: "2026-01-24", to: "2026-02-01" };
    const second = { from: "2026-02-02", to: "2026-02-23" };
    expect(inCountingRange(lines, outings, first).map((l) => l.amount)).toEqual([4000, -1500, 900]);
    expect(inCountingRange(lines, outings, second).map((l) => l.amount)).toEqual([700, 300]);
  });

  test("counting date: outing's date for dated outings, else the payment date", () => {
    const dates = outingDates([
      { id: 1, date: "2026-01-30" },
      { id: 2, date: null },
    ]);
    expect(countingDate({ date: "2026-02-03", outingId: 1 }, dates)).toBe("2026-01-30");
    expect(countingDate({ date: "2025-11-02", outingId: 1 }, dates)).toBe("2026-01-30");
    expect(countingDate({ date: "2026-02-04", outingId: 2 }, dates)).toBe("2026-02-04");
    expect(countingDate({ date: "2026-02-05", outingId: 99 }, dates)).toBe("2026-02-05");
    expect(countingDate({ date: "2026-02-06", outingId: null }, dates)).toBe("2026-02-06");
    expect(inCountingRange([{ date: "2026-02-03", outingId: 1 }], dates, { from: "2026-01-30", to: "2026-01-30" })).toHaveLength(1);
  });
});
