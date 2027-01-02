import { describe, expect, test } from "bun:test";
import { leftoverTerm } from "./leftover-term";

describe("leftoverTerm", () => {
  test("the planned amount minus what was used, whatever the account holds", () => {
    const pots = [{ potId: 1, balance: 10000 }];
    expect(leftoverTerm({ planned: 7000, funds: 15000, pots, used: 2000 })).toEqual({
      available: 7000,
      balance: 5000,
      difference: 0,
      covered: 5000,
      shortfall: 0,
      overspent: [],
    });
    expect(leftoverTerm({ planned: 7000, funds: 12000, pots, used: 2000 })).toMatchObject({ balance: 5000, difference: -3000, covered: 2000, shortfall: 0 });
    expect(leftoverTerm({ planned: 7000, funds: 16000, pots, used: 2000 })).toMatchObject({ balance: 5000, difference: 1000, covered: 6000 });
  });

  test("an overspent pot is its own shortage, not Over's", () => {
    const pots = [
      { potId: 1, balance: 10000 },
      { potId: 2, balance: -1000 },
      { potId: 3, balance: -2000 },
    ];
    const result = leftoverTerm({ planned: 2000, funds: 6500, pots, used: 1500 });
    expect(result).toEqual({ available: 2000, balance: 500, difference: -1000, covered: 0, shortfall: 3500, overspent: [{ potId: 3, amount: 2000 }, { potId: 2, amount: 1000 }] });
    expect(10000 - 6500).toBe(result.shortfall);
  });

  test("the account covers the pots before Over", () => {
    const pots = [{ potId: 1, balance: 5000 }, { potId: 2, balance: -1000 }];
    expect(leftoverTerm({ planned: 1000, funds: 4400, pots, used: 0 })).toMatchObject({ balance: 1000, covered: 0, shortfall: 600 });
    expect(leftoverTerm({ planned: 1000, funds: 5500, pots, used: 0 })).toMatchObject({ balance: 1000, covered: 500, shortfall: 0 });
  });
});
