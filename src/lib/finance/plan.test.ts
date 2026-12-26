import { constantAmount as c } from "./amounts";
import { describe, expect, test } from "bun:test";
import { isoDay, parseDay } from "./dates";
import { bufferNeededPerYear, buildOverview, movementsBetween, neededPerYear, outflowDays, reserveNeeded, resolveTransfers, type PlanInput } from "./plan";

describe("reserveNeeded", () => {
  test("nothing needed when the next transfer comes before the charge", () => {
    expect(reserveNeeded([{ day: 30, amount: 100 }], [{ day: 10, share: 100 }])).toBe(0);
  });
  test("full amount needed when the charge comes before the next transfer", () => {
    expect(reserveNeeded([{ day: 10, amount: 100 }, { day: 40, amount: 100 }], [{ day: 30, share: 100 }])).toBe(100);
  });
  test("a charge on a transfer day is paid before the transfer arrives", () => {
    expect(reserveNeeded([{ day: 10, amount: 100 }], [{ day: 10, share: 100 }])).toBe(100);
  });
});

const input: PlanInput = {
  incomes: [
    { id: 1, name: "Bijbaan", amounts: c(10000), cycle: { type: "monthly", day: 20 }, main: false },
    { name: "Salaris", amounts: c(50000), cycle: { type: "monthly", day: 24 }, main: true },
  ],
  transfers: [{ name: "Overboeking", cycle: { type: "monthly", day: 24 }, amount: "auto" }],
  expenses: [
    { name: "Telefoon", amounts: c(2000), cycle: { type: "monthly", day: 16 }, account: "fixed" },
    { name: "Domein", amounts: c(12000), cycle: { type: "yearly", month: 7, day: 1 }, account: "fixed" },
    { name: "Kapper", amounts: c(1000), cycle: { type: "monthly", day: 1 }, account: "current" },
  ],
};

describe("buildOverview", () => {
  const today = parseDay("2026-10-25");

  test("target is the sum of the envelopes", () => {
    const o = buildOverview(input, today, { window: 31 });
    const reserved = Object.fromEntries(o.expenses.map((line) => [line.name, line.reserved]));
    expect(reserved.Telefoon).toBe(2000);
    // 8 transfers of 10 euro left until 1 July (Nov..Jun), so 40 euro must already be there.
    expect(reserved.Domein).toBe(4000);
    expect(reserved.Kapper).toBe(1000);
    expect(o.target).toBe(7000);
    expect(o.transfers.map((t) => t.amount)).toEqual([4000]);
    expect(o.warnings).toEqual([]);
  });

  test("upcoming lists every kind of movement", () => {
    const o = buildOverview(input, today, { window: 31 });
    expect(o.upcoming.map((m) => `${m.kind}:${m.name}`)).toEqual([
      "refund:Kapper",
      "charge:Telefoon",
      "income:Bijbaan",
      "income:Salaris",
      "transfer:Overboeking",
    ]);
  });

  test("free money runs until the next main income", () => {
    const o = buildOverview(input, today, { window: 31, current: { amount: 30000, date: today } });
    expect(o.current?.periodEnd).toBe(parseDay("2026-11-24"));
    expect(o.current?.additions.map((m) => m.name)).toEqual(["Bijbaan"]);
    expect(o.current?.free).toBe(40000);
    expect(o.current?.daysLeft).toBe(30);
  });

  test("an older current balance counts the incomes and transfers since then", () => {
    const o = buildOverview(input, today, { window: 31, current: { amount: 1000, date: parseDay("2026-10-23") } });
    // + Salaris (24 Oct) + Bijbaan (20 Nov) − transfer (24 Oct)
    expect(o.current?.free).toBe(1000 + 50000 + 10000 - 4000);
  });

  test("an older fixed balance is projected to today", () => {
    const o = buildOverview(input, today, { window: 31, fixed: { amount: 3000, date: parseDay("2026-10-15") } });
    // − Telefoon (16 Oct) + transfer (24 Oct)
    expect(o.fixed?.expected).toBe(3000 - 2000 + 4000);
    expect(o.fixed?.difference).toBe(5000 - 7000);
  });

  test("a fixed transfer below the need warns", () => {
    const o = buildOverview(
      { ...input, transfers: [{ name: "Vast", cycle: { type: "monthly", day: 24 }, amount: c(1000) }] },
      today,
      { window: 0 },
    );
    expect(o.warnings).toHaveLength(1);
  });

  test("works without anything defined", () => {
    const o = buildOverview({ ...input, incomes: [], expenses: [] }, today, {
      window: 31,
      current: { amount: 500, date: today },
    });
    expect(o.target).toBe(0);
    expect(o.transfers.map((t) => t.amount)).toEqual([0]);
    expect(o.upcoming).toEqual([]);
    expect(o.current?.free).toBe(500);
    expect(o.current?.periodEnd).toBeUndefined();
  });
});

describe("several transfers", () => {
  const today = parseDay("2026-10-25");
  const split: PlanInput = {
    ...input,
    transfers: [
      { name: "Na bijbaan", cycle: { type: "monthly", day: 21 }, amount: { income: 1 } },
      { name: "Na salaris", cycle: { type: "monthly", day: 25 }, amount: "auto" },
    ],
    // 160 euro per month: more than the side job alone.
    expenses: [{ name: "Huur", amounts: c(16000), cycle: { type: "monthly", day: 28 }, account: "current" }],
  };

  test("a linked income counts first, auto covers the rest", () => {
    expect(resolveTransfers(split, today).map((t) => [t.name, t.amount, t.source])).toEqual([
      ["Na bijbaan", 10000, "income"],
      ["Na salaris", 6000, "auto"],
    ]);
  });

  test("auto transfers split the rest and round up to the cent", () => {
    const withFixed = (fixed: number) =>
      resolveTransfers(
        {
          ...split,
          transfers: [
            { name: "A", cycle: { type: "monthly", day: 5 }, amount: "auto" },
            { name: "B", cycle: { type: "monthly", day: 25 }, amount: "auto" },
            { name: "C", cycle: { type: "monthly", day: 15 }, amount: c(fixed) },
          ],
        },
        today,
      ).map((t) => t.amount);
    // (160 − 30.50) / 2 = 64.75: exact, no rounding to euros
    expect(withFixed(3050)).toEqual([6475, 6475, 3050]);
    // (160 − 30.01) / 2 = 64.995 → 65.00
    expect(withFixed(3001)).toEqual([6500, 6500, 3001]);
  });

  test("envelopes get their share of every transfer", () => {
    const o = buildOverview(split, today, { window: 31 });
    // Next charge 28 Oct comes before any transfer: the full 160 must be there.
    expect(o.expenses[0]?.reserved).toBe(16000);
    expect(o.transfers.map((t) => t.name)).toEqual(["Na salaris", "Na bijbaan"]);
    expect(o.monthly.transfer).toBe(16000);
    expect(o.warnings).toEqual([]);
    expect(o.upcoming.filter((m) => m.kind === "transfer").map((m) => [m.name, m.amount])).toEqual([
      ["Na salaris", 6000],
      ["Na bijbaan", 10000],
      ["Na salaris", 6000],
    ]);
  });

  test("a charge between two transfers only needs what came in", () => {
    // Charge on the 23rd: the 21st transfer (100 of 160) is in, the 25th not yet.
    const o = buildOverview(
      { ...split, expenses: [{ ...split.expenses[0], cycle: { type: "monthly", day: 23 } }] },
      parseDay("2026-10-24"),
      { window: 0 },
    );
    // From 24 Oct: 25 Oct +60, 21 Nov +100, 23 Nov −160 → nothing needed up front.
    expect(o.expenses[0]?.reserved).toBe(0);
  });

  test("a current-account expense leaves the fixed-costs account the day before it is due", () => {
    // Huur due 28 Oct: refund on 27 Oct, so nothing is reserved at the end of that day.
    const before = buildOverview(split, parseDay("2026-10-26"), { window: 2 });
    expect(before.expenses[0]?.reserved).toBe(16000);
    expect(before.upcoming.filter((m) => m.kind === "refund").map((m) => m.day)).toEqual([parseDay("2026-10-27")]);
    const dayBefore = buildOverview(split, parseDay("2026-10-27"), { window: 0 });
    expect(dayBefore.expenses[0]?.reserved).toBe(0);
    expect(dayBefore.expenses[0]?.nextDue).toBe(parseDay("2026-10-28"));
  });

  test("a linked income that is not active gives 0 and a warning", () => {
    const o = buildOverview({ ...split, incomes: split.incomes.filter((i) => i.id !== 1) }, today, { window: 0 });
    expect(o.transfers.find((t) => t.name === "Na bijbaan")?.amount).toBe(0);
    expect(o.transfers.find((t) => t.name === "Na salaris")?.amount).toBe(16000);
    expect(o.warnings).toHaveLength(1);
  });
});

describe("expense bounds", () => {
  const d = parseDay;
  const current = {
    id: 1,
    name: "Telefoon",
    amounts: c(2000),
    cycle: { type: "monthly", day: 10 },
    account: "current",
  } as const;

  test("each movement is checked on its own day: no refund the day before from, the next one counts", () => {
    const bounded = { ...current, from: d("2026-10-10") };
    expect(outflowDays(bounded, d("2026-10-01"), d("2026-11-30"))).toEqual([d("2026-11-09")]);
    expect(outflowDays({ ...bounded, from: d("2026-10-09") }, d("2026-10-01"), d("2026-10-31"))).toEqual([
      d("2026-10-09"),
    ]);
  });

  test("nothing after until", () => {
    const fixed = { ...current, account: "fixed" as const, until: d("2026-11-10") };
    const movements = movementsBetween(
      { incomes: [], transfers: [], expenses: [fixed] },
      d("2026-10-01"),
      d("2027-01-31"),
    );
    expect(movements.map((m) => m.day)).toEqual([d("2026-10-10"), d("2026-11-10")]);
  });

  test("an expense whose until is before today counts nowhere in the averages; a future from does", () => {
    const today = d("2026-10-25");
    const ended = { ...current, until: d("2026-10-24") };
    const future = { ...current, id: 2, name: "Hosting", amounts: c(500), from: d("2027-03-01") };
    const plan: PlanInput = {
      incomes: [],
      transfers: [{ name: "Overboeking", cycle: { type: "monthly", day: 26 }, amount: "auto" }],
      expenses: [ended, future],
    };
    expect(neededPerYear(plan, today)).toBe(500 * 12);
    expect(neededPerYear(plan, d("2026-10-24"))).toBe(2500 * 12);
    expect(resolveTransfers(plan, today)[0]?.amount).toBe(500);
    const o = buildOverview(plan, today, { window: 31 });
    expect(o.expenses.map((line) => line.name)).toEqual(["Hosting"]);
    expect(o.monthly.costs).toBe(500);
    expect(o.expenses[0]?.nextDue).toBe(d("2027-03-10"));
  });

  test("no next due day after until", () => {
    const o = buildOverview(
      { incomes: [], transfers: [], expenses: [{ ...current, until: d("2026-10-30") }] },
      d("2026-10-25"),
      { window: 0 },
    );
    expect(o.expenses[0]?.nextDue).toBeNull();
    expect(o.expenses[0]?.reserved).toBe(0);
  });
});

describe("buffer transfers", () => {
  const today = parseDay("2026-10-25");
  const pots = [
    { id: 1, amounts: c(2000), from: parseDay("2026-01-01") },
    { id: 2, amounts: c(1500), from: parseDay("2026-06-01") },
  ];
  const withBuffer: PlanInput = {
    incomes: [{ id: 1, name: "Salaris", amounts: c(50000), cycle: { type: "monthly", day: 25 }, main: true }],
    expenses: [{ name: "Telefoon", amounts: c(2000), cycle: { type: "monthly", day: 16 }, account: "fixed" }],
    transfers: [
      { name: "Vaste lasten", cycle: { type: "monthly", day: 25 }, amount: "auto" },
      { name: "Buffer", cycle: { type: "monthly", day: 26 }, amount: "auto", account: "buffer" },
    ],
    pots,
  };

  test("auto: the fixed-costs transfer covers the expenses, the buffer transfer the pots", () => {
    const lines = resolveTransfers(withBuffer, today);
    expect(lines.map((line) => [line.name, line.account, line.amount])).toEqual([
      ["Vaste lasten", "fixed", 2000],
      ["Buffer", "buffer", 3500],
    ]);
  });

  test("running pots are paid from the current account: not in the buffer transfer or its warning", () => {
    const withRunning: PlanInput = {
      ...withBuffer,
      pots: [...pots, { id: 3, kind: "running", amounts: c(20000), from: parseDay("2026-01-01") }],
    };
    expect(resolveTransfers(withRunning, today)[1].amount).toBe(3500);
    expect(bufferNeededPerYear(withRunning, today)).toBe(3500 * 12);
    const fixedBuffer: PlanInput = {
      ...withRunning,
      transfers: [withBuffer.transfers[0], { name: "Buffer", cycle: { type: "monthly", day: 26 }, amount: c(3500), account: "buffer" }],
    };
    expect(buildOverview(fixedBuffer, today, { window: 31 }).warnings.filter((w) => w.includes("buffer"))).toEqual([]);
  });

  test("a buffer transfer on another cycle is scaled by occurrences per year", () => {
    const biweekly: PlanInput = {
      ...withBuffer,
      transfers: [{ name: "Buffer", cycle: { type: "interval", days: 14, anchor: "2026-10-26" }, amount: "auto", account: "buffer" }],
    };
    expect(resolveTransfers(biweekly, today)[0].amount).toBe(Math.ceil((3500 * 12) / (365.2425 / 14)));
  });

  test("a fixed buffer amount counts first; without pots auto is 0", () => {
    const fixedFirst: PlanInput = {
      ...withBuffer,
      transfers: [
        ...withBuffer.transfers,
        { name: "Extra buffer", cycle: { type: "monthly", day: 1 }, amount: c(1000), account: "buffer" },
      ],
    };
    expect(resolveTransfers(fixedFirst, today).map((line) => line.amount)).toEqual([2000, 2500, 1000]);
    expect(resolveTransfers({ ...withBuffer, pots: [] }, today)[1].amount).toBe(0);
  });

  test("buffer transfers don't carry expenses; they are their own movement and monthly line", () => {
    const o = buildOverview(withBuffer, today, { window: 31 });
    const without = buildOverview({ ...withBuffer, transfers: [withBuffer.transfers[0]], pots: [] }, today, { window: 31 });
    expect(o.target).toBe(without.target);
    expect(o.monthly.transfer).toBe(2000);
    expect(o.monthly.buffer).toBe(3500);
    expect(o.upcoming.find((m) => m.name === "Buffer")?.kind).toBe("buffer");
    expect(o.warnings).toEqual([]);
  });

  test("free to spend: buffer transfers are deductions, a pot purchase still to withdraw is added back", () => {
    const o = buildOverview(withBuffer, today, {
      window: 31,
      current: { amount: 100000, date: today, toWithdraw: 4000 },
    });
    expect(o.current?.deductions.map((m) => [m.name, m.kind, m.amount])).toEqual([["Buffer", "buffer", 3500]]);
    expect(o.current?.toWithdraw).toBe(4000);
    expect(o.current?.free).toBe(100000 - 3500 + 4000);
  });

  test("leftover: free to spend minus what the running pots still hold", () => {
    const o = buildOverview(withBuffer, today, {
      window: 31,
      current: { amount: 100000, date: today, reserves: [{ potId: 1, amount: 6600 }, { potId: 2, amount: 6200 }] },
    });
    expect(o.current?.reserves).toHaveLength(2);
    expect(o.current?.leftover).toBe(100000 - 3500 - 12800);
  });

  test("a refund still to be paid isn't free, what the buffer misses isn't left over", () => {
    const o = buildOverview(withBuffer, today, {
      window: 31,
      current: { amount: 100000, date: today, toPay: [{ name: "Telefoon", day: today + 1, amount: 2000 }], toBuffer: 1500 },
    });
    expect(o.current?.free).toBe(100000 - 3500 - 2000);
    expect(o.current?.leftover).toBe(100000 - 3500 - 2000 - 1500);
  });

  test("income paid before its day: not added twice, and not free when it's for the next period", () => {
    const base = buildOverview(withBuffer, today, { window: 31, current: { amount: 100000, date: today } }).current!;
    const income = withBuffer.incomes[0];
    const early = { incomeId: income.id!, name: income.name, day: base.periodEnd!, amount: 50000 };
    const o = buildOverview(withBuffer, today, { window: 31, current: { amount: 150000, date: today, early: [early] } });
    expect(o.current?.early).toEqual([early]);
    expect(o.current?.free).toBe(base.free);
    const next = buildOverview(withBuffer, base.periodEnd!, { window: 31, current: { amount: 150000, date: base.periodEnd! - 2, early: [early] } });
    expect(next.current?.early).toEqual([]);
    expect(next.current?.additions.some((m) => m.day === early.day)).toBe(false);
  });

  test("pots without a buffer transfer warn", () => {
    const o = buildOverview({ ...withBuffer, transfers: [withBuffer.transfers[0]] }, today, { window: 31 });
    expect(o.warnings.some((warning) => warning.includes("buffer"))).toBe(true);
  });
});

describe("amount timelines", () => {
  const d = parseDay;
  const today = d("2026-10-25");
  const raise = (from: string, before: number, after: number) => [
    { from: null, amount: before },
    { from: d(from), amount: after },
  ];
  const plan: PlanInput = {
    incomes: [{ id: 1, name: "Salaris", amounts: raise("2027-02-01", 50000, 55000), cycle: { type: "monthly", day: 24 }, main: true }],
    transfers: [{ name: "Overboeking", cycle: { type: "monthly", day: 25 }, amount: "auto" }],
    expenses: [{ name: "Telefoon", amounts: raise("2027-01-01", 2000, 2600), cycle: { type: "monthly", day: 16 }, account: "fixed" }],
  };

  test("every occurrence takes the amount valid on its day; earlier ones keep theirs", () => {
    const movements = movementsBetween(plan, d("2026-12-01"), d("2027-02-28"));
    const amounts = (kind: string) => movements.filter((m) => m.kind === kind).map((m) => [isoDay(m.day), m.amount]);
    expect(amounts("income")).toEqual([
      ["2026-12-24", 50000],
      ["2027-01-24", 50000],
      ["2027-02-24", 55000],
    ]);
    expect(amounts("charge")).toEqual([
      ["2026-12-16", 2000],
      ["2027-01-16", 2600],
      ["2027-02-16", 2600],
    ]);
  });

  test("a change from a date leaves every earlier movement exactly as before", () => {
    const constant: PlanInput = {
      ...plan,
      incomes: [{ ...plan.incomes[0], amounts: c(50000) }],
      expenses: [{ ...plan.expenses[0], amounts: c(2000) }],
      transfers: [{ name: "Vast", cycle: { type: "monthly", day: 25 }, amount: c(2000) }],
    };
    const changed: PlanInput = {
      ...plan,
      transfers: [{ name: "Vast", cycle: { type: "monthly", day: 25 }, amount: raise("2027-01-01", 2000, 2600) }],
    };
    const before = (input: PlanInput) => movementsBetween(input, d("2026-01-01"), d("2026-12-31"));
    expect(before(changed)).toEqual(before(constant));
    // The checkpoint expectation only uses movements before the change; the required balance looks ahead.
    const fixed = (input: PlanInput) =>
      buildOverview(input, d("2026-12-31"), { window: 31, fixed: { amount: 5000, date: d("2026-11-01") } }).fixed;
    expect(fixed(changed)?.expected).toBe(fixed(constant)!.expected);
  });

  test("a known rise is saved up for from today: the auto transfer and averages use the highest amount ahead", () => {
    expect(neededPerYear(plan, today)).toBe(2600 * 12);
    const o = buildOverview(plan, today, { window: 31 });
    expect(o.transfers[0].amount).toBe(2600);
    expect(o.expenses[0]).toMatchObject({ amount: 2000, monthly: 2600 });
    expect(o.monthly.income).toBe(50000);
    // A fall only counts from its date.
    const lower = { ...plan, expenses: [{ ...plan.expenses[0], amounts: raise("2027-01-01", 2600, 2000) }] };
    expect(neededPerYear(lower, today)).toBe(2600 * 12);
    expect(neededPerYear(lower, d("2027-01-01"))).toBe(2000 * 12);
  });

  test("an income-linked transfer follows the income's timeline per occurrence", () => {
    const linked: PlanInput = {
      ...plan,
      transfers: [{ name: "Alles", cycle: { type: "monthly", day: 25 }, amount: { income: 1 } }],
    };
    const transfers = movementsBetween(linked, d("2027-01-01"), d("2027-02-28")).filter((m) => m.kind === "transfer");
    expect(transfers.map((m) => m.amount)).toEqual([50000, 55000]);
    expect(resolveTransfers(linked, d("2027-02-01"))[0]).toMatchObject({ amount: 55000, source: "income" });
  });
});
