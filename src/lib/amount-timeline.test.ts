import { describe, expect, test } from "bun:test";
import { amountsHint, parseAmountRows } from "./amount-timeline";
import { parseDay } from "./finance/dates";

const plain = (text: string | undefined) => text?.replace(/\u00a0/g, " ");

describe("parseAmountRows", () => {
  test("first row from the beginning, later rows sorted by date", () => {
    const parsed = parseAmountRows([
      { from: "ignored", amount: "500" },
      { from: "2027-03-01", amount: "600,50" },
      { from: "2027-02-01", amount: "550" },
    ]);
    expect(parsed).toEqual({
      ok: true,
      amounts: [
        { from: null, amount: 500 },
        { from: "2027-02-01", amount: 550 },
        { from: "2027-03-01", amount: 600.5 },
      ],
    });
  });

  test("invalid or empty amount", () => {
    expect(parseAmountRows([{ from: "", amount: "" }]).ok).toBe(false);
    expect(parseAmountRows([{ from: "", amount: "20" }, { from: "2027-02-01", amount: "abc" }])).toEqual({
      ok: false,
      error: "Vul een geldig bedrag in (wijziging 1), bijv. 19,49",
    });
    expect(parseAmountRows([{ from: "", amount: "-5" }], { allowNegative: false }).ok).toBe(false);
  });

  test("missing date", () => {
    expect(parseAmountRows([{ from: "", amount: "20" }, { from: "", amount: "25" }])).toEqual({
      ok: false,
      error: "Vul een datum in bij wijziging 1",
    });
  });

  test("duplicate dates", () => {
    const rows = [
      { from: "", amount: "20" },
      { from: "2027-02-01", amount: "25" },
      { from: "2027-02-01", amount: "30" },
    ];
    expect(parseAmountRows(rows)).toEqual({ ok: false, error: "Elke datum mag maar één keer voorkomen" });
  });
});

describe("amountsHint", () => {
  const amounts = [
    { from: null, amount: 500 },
    { from: "2027-02-01", amount: 550 },
  ];

  test("none for one amount", () => {
    expect(amountsHint([{ from: null, amount: 500 }], parseDay("2026-10-25"))).toBeUndefined();
  });

  test("next future change", () => {
    expect(plain(amountsHint(amounts, parseDay("2026-10-25")))).toBe("→ € 550,00 vanaf 1 feb 2027");
  });

  test("latest past change", () => {
    expect(plain(amountsHint(amounts, parseDay("2027-02-01")))).toBe("sinds 1 feb 2027");
  });
});
