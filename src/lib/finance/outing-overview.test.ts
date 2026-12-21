import { describe, expect, test } from "bun:test";
import { parseDay } from "./dates";
import { change, looseOutings, outingKindTotals, outingTermijnen, recurringRows } from "./outing-overview";
import type { Cycle } from "./schemas";

const monthly15: Cycle = { type: "monthly", day: 15 };
// Selected termijn 15 Apr - 14 May; the two before start 15 Mar and 15 Feb.
const period = { start: parseDay("2026-04-15"), end: parseDay("2026-05-14") };

const outings = [
  { id: 1, name: "Pubquiz", date: "2026-04-16", endDate: null },
  { id: 2, name: "Pubquiz ", date: "2026-04-23", endDate: null },
  { id: 3, name: "Pubquiz", date: "2026-03-20", endDate: null },
  { id: 4, name: "Pubquiz", date: "2026-02-20", endDate: null },
  { id: 12, name: "Pubquiz", date: "2026-03-01", endDate: null },
  { id: 5, name: "Verjaardag", date: "2026-04-30", endDate: null },
  { id: 6, name: "Weekend weg", date: "2026-05-10", endDate: "2026-05-12" },
  { id: 7, name: "Etentje", date: null, endDate: null },
  { id: 8, name: "Concert", date: "2026-04-18", endDate: null },
  { id: 9, name: "Bowlen", date: "2026-03-25", endDate: null },
  { id: 10, name: "Karaoke", date: "2026-03-01", endDate: null },
  { id: 11, name: "Karaoke", date: "2026-02-25", endDate: null },
];
const categories = [
  { id: 1, excluded: false },
  { id: 2, excluded: true },
];
const s = (outingId: number, amount: number, date = "2026-04-01", extra: { categoryId?: number; potId?: number } = {}) => ({
  outingId,
  amount,
  date,
  categoryId: extra.categoryId ?? 1,
  potId: extra.potId ?? null,
});
const spendings = [
  s(1, 20),
  s(1, 5, "2026-04-16", { categoryId: 2 }), // excluded category
  s(2, 30),
  s(3, 15),
  s(4, 25),
  s(12, 25),
  s(5, 40),
  s(6, 100, "2026-05-15"), // paid after the termijn, counts on the trip's start
  s(6, 50, "2026-05-11", { potId: 1 }), // from a pot: counts like any spending
  s(7, 12, "2026-04-20"), // undated: its payment date
  s(8, 20, "2026-04-18"),
  s(8, -20, "2026-04-25"), // fully refunded
  s(9, 60),
  s(10, 10),
  s(11, 10),
];

const termijnen = outingTermijnen(spendings, { outings, categories }, monthly15, period, 3);

describe("outing overview", () => {
  test("termijnen: selected first, buckets by the counting rule with their kind", () => {
    expect(termijnen).toHaveLength(3);
    expect(termijnen[0].map((b) => [b.id, b.amount, b.kind])).toEqual([
      [6, 15000, "trip"],
      [5, 4000, "oneOff"],
      [2, 3000, "recurring"],
      [1, 2000, "recurring"],
      [7, 1200, "oneOff"],
      [8, 0, "oneOff"],
    ]);
    expect(termijnen[1].map((b) => b.id).sort((a, b) => a - b)).toEqual([3, 9]);
    expect(termijnen[2].map((b) => b.id).sort((a, b) => a - b)).toEqual([4, 10, 11, 12]);
  });

  test("kind totals against the termijn before; no outing of a kind before = no change", () => {
    expect(outingKindTotals(termijnen[0], termijnen[1])).toEqual([
      { kind: "recurring", total: 5000, count: 2, change: { diff: 3500, direction: "up" } },
      { kind: "oneOff", total: 5200, count: 3, change: { diff: -800, direction: "down" } },
      { kind: "trip", total: 15000, count: 1, change: null },
    ]);
    expect(outingKindTotals([], [])).toEqual([
      { kind: "recurring", total: 0, count: 0, change: null },
      { kind: "oneOff", total: 0, count: 0, change: null },
      { kind: "trip", total: 0, count: 0, change: null },
    ]);
  });

  test("recurring rows: nights and average this termijn against the nights-weighted average before", () => {
    expect(recurringRows(termijnen)).toEqual([
      // Before: 15 + 25 + 25 over 3 nights (not the average of the two termijn averages, 20).
      { name: "Pubquiz", nights: 2, average: 2500, previousAverage: 2167, change: { diff: 333, direction: "up" } },
      { name: "Karaoke", nights: 0, average: null, previousAverage: 1000, change: null },
    ]);
    expect(recurringRows([termijnen[0]])[0]).toMatchObject({ name: "Pubquiz", previousAverage: null, change: null });
    expect(recurringRows([])).toEqual([]);
  });

  test("going twice as often at the same price is no change", () => {
    const night = (id: number, amount: number) => ({
      id,
      name: "Pubquiz",
      date: null,
      known: true,
      sharedName: true,
      amount,
      count: 1,
      kind: "recurring" as const,
    });
    expect(recurringRows([[night(1, 1000), night(2, 1000)], [night(3, 1000)]])[0]).toMatchObject({
      nights: 2,
      change: { diff: 0, direction: "same" },
    });
  });

  test("loose outings: one-offs and trips, highest total first", () => {
    expect(looseOutings(termijnen[0]).map((b) => b.id)).toEqual([6, 5, 7, 8]);
  });

  test("change", () => {
    expect(change(10, 5)).toEqual({ diff: 5, direction: "up" });
    expect(change(5, 10)).toEqual({ diff: -5, direction: "down" });
    expect(change(5, 5)).toEqual({ diff: 0, direction: "same" });
    expect(change(null, 5)).toBeNull();
    expect(change(5, null)).toBeNull();
  });
});
