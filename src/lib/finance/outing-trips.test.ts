import { describe, expect, test } from "bun:test";
import { parseDay } from "./dates";
import { outingTrips } from "./outing-trips";

describe("outing trips", () => {
  const outings = [
    { id: 1, name: "Road Trip", date: "2025-06-01", endDate: "2025-06-04" },
    { id: 2, name: "Quiz Night", date: "2026-03-10", endDate: null },
    { id: 3, name: "City Break", date: "2026-02-20", endDate: "2026-02-21" },
    { id: 4, name: "Camping", date: "2026-02-20", endDate: "2026-02-22" },
    { id: 5, name: "Picnic", date: null, endDate: null },
  ];

  test("every trip newest first with its net total, cost per day and categories highest first", () => {
    const trips = outingTrips(
      [
        { amount: 40, outingId: 1, categoryId: 7 }, // a ticket months before still counts
        { amount: 25.5, outingId: 1, categoryId: 8 },
        { amount: 30, outingId: 1, categoryId: 8 },
        { amount: -10, outingId: 1, categoryId: 7 }, // money back
        { amount: 5, outingId: 1, categoryId: null },
        { amount: 12, outingId: 2, categoryId: 7 }, // single-day outing
        { amount: 9, outingId: 3, categoryId: 7 },
        { amount: 99, outingId: null, categoryId: 7 },
      ],
      outings,
    );
    expect(trips.map((t) => t.outingId)).toEqual([4, 3, 1]);
    expect(trips[2]).toEqual({
      outingId: 1,
      name: "Road Trip",
      start: parseDay("2025-06-01"),
      end: parseDay("2025-06-04"),
      days: 4,
      total: 9050,
      perDay: 2263,
      categories: [
        { categoryId: 8, total: 5550 },
        { categoryId: 7, total: 3000 },
        { categoryId: null, total: 500 },
      ],
    });
    expect(trips[1]).toMatchObject({ days: 2, total: 900, perDay: 450 });
  });

  test("a trip without spendings is there at 0; no trips, empty", () => {
    expect(outingTrips([], outings).find((t) => t.outingId === 4)).toMatchObject({ total: 0, perDay: 0, categories: [] });
    expect(outingTrips([{ amount: 5, outingId: 2, categoryId: null }], outings.slice(1, 2))).toEqual([]);
  });

  test("categories with the same total by id, no category last", () => {
    const trips = outingTrips(
      [
        { amount: 5, outingId: 3, categoryId: null },
        { amount: 5, outingId: 3, categoryId: 9 },
        { amount: 5, outingId: 3, categoryId: 2 },
      ],
      outings,
    );
    expect(trips.find((t) => t.outingId === 3)!.categories.map((c) => c.categoryId)).toEqual([2, 9, null]);
  });
});
