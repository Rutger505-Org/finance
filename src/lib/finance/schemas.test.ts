import { describe, expect, test } from "bun:test";
import {
  amountsSchema,
  balanceCreate,
  bookings,
  cashMovementCreate,
  categoryPatch,
  configSchema,
  cycleSchema,
  euros,
  expenseCreate,
  expensePatch,
  formatIssues,
  oneOffIncomeCreate,
  incomeCreate,
  potCreate,
  potPatch,
  rebook,
  settingsSchema,
  spendingCreate,
  transferSchema,
} from "./schemas";

describe("schemas", () => {
  test("amounts allow at most 2 decimals", () => {
    expect(euros.safeParse(19.49).success).toBe(true);
    expect(euros.safeParse(0.1 + 0.2).success).toBe(true);
    expect(euros.safeParse(19.495).success).toBe(false);
    expect(euros.safeParse(-1).success).toBe(false);
  });

  test("yearly cycle rejects days that never exist", () => {
    expect(cycleSchema.safeParse({ type: "yearly", month: 2, day: 29 }).success).toBe(true);
    expect(cycleSchema.safeParse({ type: "yearly", month: 2, day: 30 }).success).toBe(false);
    expect(cycleSchema.safeParse({ type: "interval", days: 28, anchor: "2026-02-30" }).success).toBe(false);
  });

  test("issues name the broken field", () => {
    const result = configSchema.safeParse({
      settings: { transfers: [{ name: "T", cycle: { type: "monthly", day: 1 }, amount: "auto" }] },
      incomes: [],
      expenses: [{ name: "X", amount: 1, cycle: { type: "weekly" }, account: "fixed" }],
    });
    expect(result.success).toBe(false);
    if (!result.success) expect(formatIssues(result.error)[0]?.path).toBe("expenses[0].cycle.type");
  });

  test("config rejects two main incomes and duplicate ids", () => {
    const income = { name: "A", amount: 1, cycle: { type: "monthly", day: 1 }, main: true };
    const result = configSchema.safeParse({
      settings: { transfers: [{ name: "T", cycle: { type: "monthly", day: 1 }, amount: "auto" }] },
      incomes: [
        { ...income, id: 1 },
        { ...income, id: 1 },
      ],
      expenses: [],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatIssues(result.error).map((issue) => issue.path)).toEqual(["incomes[1].id", "incomes"]);
    }
  });

  test("a transfer can only link an income in the same config", () => {
    const income = { id: 1, name: "A", amount: 1, cycle: { type: "monthly", day: 1 } };
    const config = (incomeId: number) => ({
      settings: { transfers: [{ name: "T", cycle: { type: "monthly", day: 2 }, amount: { income: incomeId } }] },
      incomes: [income],
      expenses: [],
    });
    expect(configSchema.safeParse(config(1)).success).toBe(true);
    const result = configSchema.safeParse(config(2));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatIssues(result.error)[0]?.path).toBe("settings.transfers[0].amount.income");
    }
  });

  test("one-off incomes are positive; a booking takes one instead of a spending", () => {
    expect(oneOffIncomeCreate.safeParse({ description: "Oude fiets verkocht", amount: 40 }).success).toBe(true);
    expect(oneOffIncomeCreate.safeParse({ description: "Oude fiets verkocht", amount: 0 }).success).toBe(false);
    expect(oneOffIncomeCreate.safeParse({ description: "Oude fiets verkocht", amount: -40 }).success).toBe(false);
    const line = { key: "k", date: "2026-11-02", amount: 25 };
    const income = { description: "Bijdrage boodschappen", amount: 25 };
    expect(bookings.safeParse([{ lines: [line], income }]).success).toBe(true);
    expect(bookings.safeParse([{ lines: [line], income, skip: "x" }]).success).toBe(false);
  });

  test("plan bookings, rebook without lines, unique transfer names, category excluded", () => {
    const line = { key: "k", date: "2026-11-02", amount: -20 };
    expect(
      bookings.safeParse([
        {
          lines: [line],
          plan: { kind: "expense", expenseId: 1, date: "2026-11-02" },
        },
      ]).success,
    ).toBe(true);
    expect(
      bookings.safeParse([{ lines: [line], plan: { kind: "fixed" } }]).success,
    ).toBe(true);
    expect(
      bookings.safeParse([
        { lines: [line], plan: { kind: "fixed", date: "2026-11-02" } },
      ]).success,
    ).toBe(false);
    expect(
      bookings.safeParse([
        { lines: [line], plan: { kind: "transfer", date: "2026-11-02" } },
      ]).success,
    ).toBe(false);
    expect(
      rebook.safeParse({ keys: ["k"], booking: { plan: { kind: "fixed" } } })
        .success,
    ).toBe(true);
    expect(
      rebook.safeParse({
        keys: ["k"],
        booking: { lines: [line], plan: { kind: "fixed" } },
      }).success,
    ).toBe(false);
    expect(
      rebook.safeParse({
        keys: ["k", "k"],
        booking: { plan: { kind: "fixed" } },
      }).success,
    ).toBe(false);
    expect(
      rebook.safeParse({ keys: ["k"], booking: { skip: "x" } }).success,
    ).toBe(false);
    const transfer = {
      name: "T",
      cycle: { type: "monthly", day: 1 },
      amount: "auto",
    };
    expect(
      settingsSchema.safeParse({ transfers: [transfer, transfer] }).success,
    ).toBe(false);
    expect(categoryPatch.safeParse({ excluded: true }).success).toBe(true);
  });
});

describe("expense bounds", () => {
  const base = { name: "Telefoon", amount: 20, cycle: { type: "monthly", day: 10 }, account: "fixed" };
  test("optional, nullable, from not after until", () => {
    expect(expenseCreate.parse(base)).not.toHaveProperty("from");
    expect(expenseCreate.safeParse({ ...base, from: "2026-01-01", until: "2026-01-01" }).success).toBe(true);
    expect(expenseCreate.safeParse({ ...base, from: "2026-02-01", until: "2026-01-01" }).success).toBe(false);
    expect(expensePatch.safeParse({ from: "2026-02-31" }).success).toBe(false);
    expect(expensePatch.safeParse({ until: null }).success).toBe(true);
  });
});

describe("pots and the buffer account", () => {
  const transfer = { name: "Buffer", cycle: { type: "monthly", day: 26 }, amount: "auto" };

  test("settings without account or bufferIban stay valid; the IBAN is normalized", () => {
    const plain = settingsSchema.parse({ transfers: [transfer] });
    expect(plain.transfers[0].account).toBeUndefined();
    expect(plain.bufferIban).toBeUndefined();
    const parsed = settingsSchema.parse({
      transfers: [{ ...transfer, account: "buffer" }],
      bufferIban: "nl91 abna 0417 1643 00",
    });
    expect(parsed.bufferIban).toBe("NL91ABNA0417164300");
    expect(parsed.transfers[0].account).toBe("buffer");
    expect(settingsSchema.safeParse({ transfers: [{ ...transfer, account: "savings" }] }).success).toBe(false);
    expect(settingsSchema.safeParse({ transfers: [transfer], bufferIban: "NL00ABNA0000000000" }).success).toBe(false);
  });

  test("pot: name and amount per termijn required, the rest optional", () => {
    expect(potCreate.parse({ name: "Kleding", amountPerTerm: 20 })).toEqual({ name: "Kleding", amountPerTerm: 20 });
    expect(potCreate.safeParse({ name: "Kleding" }).success).toBe(false);
    expect(potCreate.safeParse({ name: "Kleding", amountPerTerm: -1 }).success).toBe(false);
    expect(potPatch.parse({ active: false })).toEqual({ active: false });
  });

  test("buffer booking: money in, amount optional", () => {
    const lines = [{ key: "a", date: "2026-10-01", amount: 20 }];
    expect(bookings.safeParse([{ lines, buffer: { description: "Van buffer" } }]).success).toBe(true);
    expect(bookings.safeParse([{ lines, buffer: { description: "Van buffer", amount: -20 } }]).success).toBe(false);
    expect(bookings.safeParse([{ lines, buffer: {} }]).success).toBe(false);
  });

  test("spending potId and balances on the buffer account", () => {
    expect(spendingCreate.parse({ amount: 20, description: "Jas", potId: 1 }).potId).toBe(1);
    expect(balanceCreate.safeParse({ account: "buffer", amount: 100 }).success).toBe(true);
  });
});

describe("cash movements", () => {
  test("withdrawal and deposit need an amount > 0, a set may be 0", () => {
    for (const kind of ["withdrawal", "deposit"] as const) {
      expect(cashMovementCreate.safeParse({ kind, amount: 0, description: "x" }).success).toBe(false);
      expect(cashMovementCreate.safeParse({ kind, amount: 20, description: "x" }).success).toBe(true);
    }
    expect(cashMovementCreate.safeParse({ kind: "set", amount: 0, description: "Geteld" }).success).toBe(true);
  });
});

describe("amount timelines", () => {
  const cycle = { type: "monthly", day: 1 };
  test("first entry without a date, later ones in order", () => {
    expect(amountsSchema.safeParse([{ from: null, amount: 20 }, { from: "2027-01-01", amount: 25 }]).success).toBe(true);
    expect(amountsSchema.safeParse([{ from: "2026-01-01", amount: 20 }]).success).toBe(false);
    expect(amountsSchema.safeParse([{ from: null, amount: 20 }, { from: null, amount: 25 }]).success).toBe(false);
    expect(
      amountsSchema.safeParse([
        { from: null, amount: 20 },
        { from: "2027-02-01", amount: 25 },
        { from: "2027-01-01", amount: 30 },
      ]).success,
    ).toBe(false);
    expect(amountsSchema.safeParse([]).success).toBe(false);
  });

  test("create takes amounts or the plain amount, not both or neither", () => {
    expect(incomeCreate.safeParse({ name: "Salaris", amount: 500, cycle }).success).toBe(true);
    expect(incomeCreate.safeParse({ name: "Salaris", amounts: [{ from: null, amount: 500 }], cycle }).success).toBe(true);
    expect(incomeCreate.safeParse({ name: "Salaris", cycle }).success).toBe(false);
    expect(
      incomeCreate.safeParse({ name: "Salaris", amount: 500, amounts: [{ from: null, amount: 500 }], cycle }).success,
    ).toBe(false);
    expect(potCreate.safeParse({ name: "Kleding", amounts: [{ from: null, amount: 20 }] }).success).toBe(true);
  });

  test("patch: amountFrom needs the amount; amount and amounts don't mix", () => {
    expect(expensePatch.safeParse({ amount: 25, amountFrom: "2027-01-01" }).success).toBe(true);
    expect(expensePatch.safeParse({ amountFrom: "2027-01-01" }).success).toBe(false);
    expect(potPatch.safeParse({ amountPerTerm: 25, amounts: [{ from: null, amount: 25 }] }).success).toBe(false);
  });

  test("a fixed transfer amount can be a timeline", () => {
    expect(
      transferSchema.safeParse({ name: "T", cycle, amount: [{ from: null, amount: 50 }, { from: "2027-01-01", amount: 60 }] })
        .success,
    ).toBe(true);
  });
});
