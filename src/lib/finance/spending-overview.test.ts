import { describe, expect, test } from "bun:test";
import { counted } from "./spending";
import { spendingOverview } from "./spending-overview";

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
  test("splits into loose categories, recurring outings and other outings that add up to the total", () => {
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
    expect(overview.categories).toEqual([
      { id: 1, amount: 600, count: 2 },
      { id: null, amount: 300, count: 1 },
      { id: 2, amount: 250, count: 1 },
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
    const buckets =
      overview.categories.reduce((acc, t) => acc + t.amount, 0) +
      overview.recurring.reduce((acc, r) => acc + r.amount, 0) +
      overview.otherOutings.amount;
    expect(buckets).toBe(overview.total);
    expect(overview.total).toBe(4250);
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
    expect(overview.categories).toEqual([{ id: 1, amount: 500, count: 1 }]);
    expect(overview.recurring).toEqual([]);
    expect(overview.otherOutings).toEqual({ amount: 100, count: 1, outings: 1 });
  });

  test("empty", () => {
    expect(spendingOverview([], outings, recurring)).toEqual({
      total: 0,
      categories: [],
      recurring: [],
      otherOutings: { amount: 0, count: 0, outings: 0 },
    });
  });
});
