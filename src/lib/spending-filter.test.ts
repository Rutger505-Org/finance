import { describe, expect, test } from "bun:test";
import { filterSpendings, hasSpendingFilter, parseSpendingFilter, spendingFilterParams } from "./spending-filter";

const get = (values: Record<string, string>) => (name: string) => values[name];

describe("parseSpendingFilter", () => {
  test("ids and geen; unknown values ignored", () => {
    expect(parseSpendingFilter(get({ categorie: "3", tegenrekening: "geen", potje: "x" }))).toEqual({
      categoryId: 3,
      counterpartyId: null,
    });
    expect(hasSpendingFilter(parseSpendingFilter(get({})))).toBe(false);
  });

  test("round trip through the params", () => {
    const filter = { categoryId: null, potId: 2 };
    expect(spendingFilterParams(filter)).toEqual({ categorie: "geen", potje: "2" });
    expect(parseSpendingFilter(get(spendingFilterParams(filter)))).toEqual(filter);
  });
});

describe("filterSpendings", () => {
  const lines = [
    { id: 1, categoryId: 1, counterpartyId: 5, potId: null },
    { id: 2, categoryId: null, counterpartyId: 5, potId: 2 },
    { id: 3, categoryId: 1, counterpartyId: null, potId: 2 },
  ];
  const ids = (filter: Parameters<typeof filterSpendings>[1]) => filterSpendings(lines, filter).map((l) => l.id);

  test("every set field matches; null means without one", () => {
    expect(ids({})).toEqual([1, 2, 3]);
    expect(ids({ categoryId: 1 })).toEqual([1, 3]);
    expect(ids({ categoryId: null })).toEqual([2]);
    expect(ids({ counterpartyId: 5, potId: 2 })).toEqual([2]);
  });
});
