import { describe, expect, test } from "bun:test";
import { constantAmount } from "./amounts";
import { parseDay } from "./dates";
import { bookedLineDescription, nextOccurrences, upcomingOccurrences } from "./occurrences";

const d = parseDay;
const today = d("2026-10-25");

describe("upcomingOccurrences", () => {
  test("from today on, each at the amount valid on its day", () => {
    const item = {
      cycle: { type: "monthly", day: 25 } as const,
      amounts: [
        { from: null, amount: 500 },
        { from: d("2026-12-01"), amount: 550 },
      ],
    };
    expect(upcomingOccurrences(item, today, 3)).toEqual([
      { day: d("2026-10-25"), amount: 500 },
      { day: d("2026-11-25"), amount: 500 },
      { day: d("2026-12-25"), amount: 550 },
    ]);
  });

  test("stops at until and starts at from", () => {
    const item = {
      cycle: { type: "monthly", day: 5 } as const,
      amounts: constantAmount(20),
      from: d("2026-12-01"),
      until: d("2027-01-31"),
    };
    expect(upcomingOccurrences(item, today, 5).map((o) => o.day)).toEqual([d("2026-12-05"), d("2027-01-05")]);
  });

  test("an ended item has none", () => {
    const item = { cycle: { type: "monthly", day: 5 } as const, amounts: constantAmount(20), until: d("2026-01-31") };
    expect(upcomingOccurrences(item, today, 3)).toEqual([]);
  });
});

describe("bookedLineDescription", () => {
  test("the part after account, date and balances, also with a | inside", () => {
    expect(bookedLineDescription("123|2026-10-25|100.00|80.00|Telefoon")).toBe("Telefoon");
    expect(bookedLineDescription("123|2026-10-25|100.00|80.00|A | B")).toBe("A | B");
  });

  test("another shape: the key itself", () => {
    expect(bookedLineDescription("legacy-key")).toBe("legacy-key");
  });
});

test("nextOccurrences: all items together, earliest first, an ended one left out", () => {
  const monthly = (day: number, amount: number, until: number | null = null) => ({
    cycle: { type: "monthly", day } as const,
    amounts: constantAmount(amount),
    until,
  });
  const items = [
    { item: "Telefoon", recurring: monthly(28, 20) },
    { item: "Huur", recurring: monthly(26, 300) },
    { item: "Oud", recurring: monthly(27, 5, d("2026-09-30")) },
  ];
  expect(nextOccurrences(items, today, 3)).toEqual([
    { day: d("2026-10-26"), amount: 300, item: "Huur" },
    { day: d("2026-10-28"), amount: 20, item: "Telefoon" },
    { day: d("2026-11-26"), amount: 300, item: "Huur" },
  ]);
});
