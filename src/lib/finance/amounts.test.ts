import { describe, expect, test } from "bun:test";
import { amountAt, changeFrom, compactAmounts, constantAmount, highestFrom } from "./amounts";
import { parseDay as d } from "./dates";

const salary = [
  { from: null, amount: 500 },
  { from: d("2027-02-01"), amount: 550 },
];

describe("amountAt", () => {
  test("picks the last entry starting on or before the day", () => {
    expect(amountAt(salary, d("2020-01-01"))).toBe(500);
    expect(amountAt(salary, d("2027-01-31"))).toBe(500);
    expect(amountAt(salary, d("2027-02-01"))).toBe(550);
    expect(amountAt(salary, d("2030-01-01"))).toBe(550);
  });

  test("a constant timeline is the same amount every day", () => {
    expect(amountAt(constantAmount(20), d("1999-01-01"))).toBe(20);
  });
});

describe("highestFrom", () => {
  test("a future rise counts from today, a fall only from its date", () => {
    expect(highestFrom(salary, d("2026-10-25"))).toBe(550);
    const lower = [
      { from: null, amount: 30 },
      { from: d("2027-01-01"), amount: 20 },
    ];
    expect(highestFrom(lower, d("2026-10-25"))).toBe(30);
    expect(highestFrom(lower, d("2027-01-01"))).toBe(20);
  });

  test("ignores entries after the end", () => {
    expect(highestFrom(salary, d("2026-10-25"), d("2027-01-31"))).toBe(500);
  });
});

describe("changeFrom", () => {
  test("adds an entry, keeps later ones, replaces one on the same day", () => {
    const later = changeFrom(salary, d("2027-06-01"), 600);
    expect(later).toEqual([...salary, { from: d("2027-06-01"), amount: 600 }]);
    expect(changeFrom(later, d("2027-03-01"), 575)).toEqual([
      ...salary,
      { from: d("2027-03-01"), amount: 575 },
      { from: d("2027-06-01"), amount: 600 },
    ]);
    expect(changeFrom(salary, d("2027-02-01"), 525)).toEqual([salary[0], { from: d("2027-02-01"), amount: 525 }]);
  });

  test("the same amount adds nothing", () => {
    expect(changeFrom(constantAmount(20), d("2027-01-01"), 20)).toEqual(constantAmount(20));
  });
});

test("compactAmounts drops repeats", () => {
  expect(compactAmounts([...salary, { from: d("2027-03-01"), amount: 550 }])).toEqual(salary);
});
