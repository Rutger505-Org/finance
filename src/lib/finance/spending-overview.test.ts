import { describe, expect, test } from "bun:test";
import { counted } from "./spending";
import { spendingOverview, termijnSpendings } from "./spending-overview";

const outings = [
  { id: 1, name: "Quiz Night", date: "2026-03-10" },
  { id: 2, name: " Quiz Night ", date: "2026-03-20" },
  { id: 3, name: "Bowling", date: "2026-03-12" },
  { id: 4, name: "Board Games", date: "2026-03-05" },
  { id: 5, name: "Quiz Night", date: null },
];
const recurring = new Set(["Quiz Night", "Board Games"]);

const line = (amount: number, categoryId: number | null, outingId: number | null) => ({
  amount,
  categoryId,
  outingId,
});

describe("spending overview", () => {
  test("all spendings per category add up to the total, outing spendings per outing to the outing total", () => {
    const overview = spendingOverview(
      [
        line(500, 1, null),
        line(250, 2, null),
        line(100, 1, null),
        line(300, null, null),
        line(1200, 1, 1),
        line(800, 2, 2),
        line(400, 1, 4),
        line(700, 1, 3),
        line(-200, 2, 3),
        line(150, null, 5),
        line(50, 1, 99),
      ],
      outings,
      recurring,
    );
    // Outing spendings count under their category too.
    expect(overview.categories).toEqual([
      { id: 1, amount: 2950, count: 6 },
      { id: 2, amount: 850, count: 3 },
      { id: null, amount: 450, count: 2 },
    ]);
    expect(overview.recurring).toEqual([
      { name: "Quiz Night", amount: 2000, count: 2, outings: 2 },
      { name: "Board Games", amount: 400, count: 1, outings: 1 },
    ]);
    // Bowling isn't recurring, the undated Quiz Night and the unknown id don't fit a recurring bucket either.
    expect(overview.otherOutings).toEqual({
      amount: 700,
      count: 4,
      outings: 3,
    });
    expect(overview.categories.reduce((acc, t) => acc + t.amount, 0)).toBe(overview.total);
    expect(overview.recurring.reduce((acc, r) => acc + r.amount, 0) + overview.otherOutings.amount).toBe(
      overview.outingTotal,
    );
    expect(overview.total).toBe(4250);
    expect(overview.outingTotal).toBe(3100);
  });

  test("ties between recurring outings sort by name", () => {
    const overview = spendingOverview([line(100, null, 4), line(100, null, 1)], outings, recurring);
    expect(overview.recurring.map((r) => r.name)).toEqual(["Board Games", "Quiz Night"]);
  });

  test("pot spendings and excluded categories, filtered out by counted, land in no bucket", () => {
    const categories = [
      { id: 1, excluded: false },
      { id: 2, excluded: true },
    ];
    const fromPot = (amount: number, categoryId: number | null, outingId: number | null) => ({
      ...line(amount, categoryId, outingId),
      potId: 7,
    });
    const lines = counted(
      [
        { ...line(500, 1, null), potId: null },
        fromPot(900, 1, null),
        fromPot(300, 1, 1),
        fromPot(200, 2, 3),
        line(400, 2, null),
        line(100, 1, 3),
      ],
      categories,
    );
    const overview = spendingOverview(lines, outings, recurring);
    expect(overview.total).toBe(600);
    expect(overview.categories).toEqual([{ id: 1, amount: 600, count: 2 }]);
    expect(overview.outingTotal).toBe(100);
    expect(overview.recurring).toEqual([]);
    expect(overview.otherOutings).toEqual({ amount: 100, count: 1, outings: 1 });
  });

  test("empty", () => {
    expect(spendingOverview([], outings, recurring)).toEqual({
      total: 0,
      categories: [],
      outingTotal: 0,
      recurring: [],
      otherOutings: { amount: 0, count: 0, outings: 0 },
    });
  });
});

describe("termijn spendings", () => {
  const categories = [
    { id: 1, excluded: false },
    { id: 2, excluded: true },
  ];
  const spending = (date: string, amount: number, categoryId: number | null, outingId: number | null) => ({
    date,
    amount,
    categoryId,
    outingId,
  });

  test("counting rule, excluded categories out of the buckets but kept for the list", () => {
    const result = termijnSpendings(
      [
        spending("2026-01-20", 30, 1, 1), // ticket months before: counts on the outing's date
        spending("2026-03-11", 5.5, 1, null),
        spending("2026-03-11", 8, 2, null), // excluded category
        spending("2026-04-01", 2, 1, 2), // Tikkie after the termijn, outing inside it
        spending("2026-03-15", 9, 1, 6), // outing outside the termijn (no such id: payment date)
        spending("2026-04-02", 7, 1, null), // after the termijn
      ],
      { outings, categories },
      { from: "2026-03-01", to: "2026-03-31" },
      recurring,
    );
    expect(result.spendings.map((s) => s.amount)).toEqual([30, 5.5, 8, 2, 9]);
    expect(result.excluded).toEqual({ count: 1, amount: 800 });
    expect(result.overview.total).toBe(4650);
    expect(result.overview.categories).toEqual([{ id: 1, amount: 4650, count: 4 }]);
    expect(result.overview.outingTotal).toBe(4100);
    expect(result.overview.recurring).toEqual([{ name: "Quiz Night", amount: 3200, count: 2, outings: 2 }]);
    expect(result.overview.otherOutings).toEqual({ amount: 900, count: 1, outings: 1 });
    expect(result.fromPots).toEqual({ count: 0, amount: 0 });
  });

  test("pot spendings out of the buckets and the excluded count, kept for the list", () => {
    const result = termijnSpendings(
      [
        spending("2026-03-11", 5.5, 1, null),
        { ...spending("2026-03-12", 20, 1, null), potId: 1 },
        { ...spending("2026-03-13", 4, 2, null), potId: 1 }, // pot spending in an excluded category: only a pot one
        spending("2026-03-14", 8, 2, null),
      ],
      { outings, categories },
      { from: "2026-03-01", to: "2026-03-31" },
      recurring,
    );
    expect(result.spendings).toHaveLength(4);
    expect(result.fromPots).toEqual({ count: 2, amount: 2400 });
    expect(result.excluded).toEqual({ count: 1, amount: 800 });
    expect(result.overview.total).toBe(550);
  });
});
