import { describe, expect, test } from "bun:test";
import { isValidIban } from "./schemas";
import { totalsBy } from "./spending";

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
});
