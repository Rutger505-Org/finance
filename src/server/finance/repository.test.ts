import { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { serializeOverview } from "@/lib/finance/serialize";
import { env } from "@/env";
import { parseDay } from "@/lib/finance/dates";
import {
  configSchema,
  counterpartyCreate,
  savingsAccountCreate,
  type PlanBooking,
} from "@/lib/finance/schemas";
import { counted } from "@/lib/finance/spending";
import * as schema from "@/server/db/schema";
import { HttpError } from "@/server/http-error";
import { getTableName, isTable, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createRepository, type Repository } from "./repository";

const db = drizzle(new PGlite(), { schema });
const repository: Repository = createRepository(db);
const today = parseDay("2026-10-25");

beforeAll(async () => await migrate(db, { migrationsFolder: "./drizzle" }));

/** Starting PostgreSQL per test is slow, so empty its tables and put back what the migration fills. */
beforeEach(async () => {
  const tables = Object.values(schema).filter((value) => isTable(value)).map((table) => `"${getTableName(table)}"`);
  await db.execute(sql.raw(`truncate ${tables.join(", ")} restart identity cascade`));
  await db.insert(schema.scenario).values({ name: "Huidig", real: true });
  await db.insert(schema.category).values(
    ["Drinken", "Eten", "Tickets", "Tech/opleiding", "Vervoer", "Overig"].map((name) => ({ name })),
  );
});

/** A line skipped by an old booking: new bookings can't skip. */
const insertSkipped = async (
  key: string,
  date: string,
  cents: number,
  reason = "Eigen rekening",
) =>
  await db
        .insert(schema.bookedLine)
        .values({ key, date, amount: cents, skipReason: reason });

const monthly = (day: number) => ({ type: "monthly", day }) as const;

describe("repository", () => {
  test("only one main income", async () => {
    const a = await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const b = await repository.createIncome({ name: "Bijbaan", amount: 100, cycle: monthly(10), main: true });
    expect((await repository.getIncome(a.id)).main).toBe(false);
    expect((await repository.getIncome(b.id)).main).toBe(true);
    await repository.updateIncome(a.id, { main: true }, today);
    expect((await repository.getIncome(b.id)).main).toBe(false);
  });

  test("amounts survive the round trip through cents", async () => {
    const expense = await repository.createExpense({ name: "Telefoon", amount: 12.34, cycle: monthly(5), account: "fixed" });
    expect(expense).toEqual({
      id: expense.id,
      name: "Telefoon",
      amounts: [{ from: null, amount: 12.34 }],
      cycle: monthly(5),
      account: "fixed",
      from: null,
      until: null,
      active: true,
      scenarioIds: null,
      note: null,
    });
  });

  test("scenarios: the overview only uses items of the real one", async () => {
    const [real] = await repository.listScenarios();
    expect(real).toMatchObject({ name: "Huidig", real: true });
    const other = await repository.createScenario({ name: "Ander huis" });
    await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    await repository.createExpense({ name: "Sport", amount: 30, cycle: monthly(1), account: "current" });
    await repository.createExpense({ name: "Hier", amount: 50, cycle: monthly(1), account: "current", scenarioIds: [real.id] });
    await repository.createExpense({ name: "Daar", amount: 400, cycle: monthly(1), account: "current", scenarioIds: [other.id] });
    expect((await repository.overview(today)).expenses.map((line) => line.name).sort()).toEqual(["Hier", "Sport"]);

    await repository.updateScenario(other.id, { real: true });
    expect(await repository.realScenarioId()).toBe(other.id);
    expect((await repository.overview(today)).expenses.map((line) => line.name).sort()).toEqual(["Daar", "Sport"]);
    await expect(repository.updateScenario(other.id, { real: false })).rejects.toThrow(HttpError);
    await expect(repository.deleteScenario(other.id)).rejects.toThrow(HttpError);
  });

  test("deleting a scenario deletes its own items, others lose it", async () => {
    const [real] = await repository.listScenarios();
    const other = await repository.createScenario({ name: "Ander huis" });
    const only = await repository.createExpense({ name: "Daar", amount: 400, cycle: monthly(1), account: "current", scenarioIds: [other.id] });
    const both = await repository.createExpense({
      name: "Beide",
      amount: 10,
      cycle: monthly(1),
      account: "current",
      scenarioIds: [real.id, other.id],
    });
    await expect(repository.createExpense({ name: "X", amount: 1, cycle: monthly(1), account: "current", scenarioIds: [99] })).rejects.toThrow(
            HttpError,
          );
    await repository.deleteScenario(other.id);
    await expect(repository.getExpense(only.id)).rejects.toThrow(HttpError);
    expect((await repository.getExpense(both.id)).scenarioIds).toEqual([real.id]);
    expect(await repository.listScenarios()).toHaveLength(1);
  });

  describe("deleting a scenario follows the rules of deleting its items", () => {
    /** The first scenario, no longer the real one: its items have history. */
    async function formerScenario() {
      const old = await repository.realScenarioId();
      const next = await repository.createScenario({ name: "Nieuw", real: true });
      return { old, next: next.id, scenarioIds: [old] };
    }
    const refused = async (id: number, message: RegExp) => {
      await expect(repository.deleteScenario(id)).rejects.toThrow(message);
      expect(await repository.listScenarios()).toHaveLength(2);
    };

    test("booked lines and transfers keep their expense and income", async () => {
      const real = await repository.realScenarioId();
      const phone = await repository.createExpense({ name: "Telefoon", amount: 20, cycle: monthly(5), account: "current", scenarioIds: [real] });
      const salary = await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), scenarioIds: [real] });
      const shared = await repository.createExpense({ name: "Sport", amount: 30, cycle: monthly(1), account: "current" });
      await repository.book([{ lines: [{ key: "phone", date: "2026-10-05", amount: -20 }], plan: { kind: "expense", expenseId: phone.id, date: "2026-10-05" } }], today);
      await repository.book([{ lines: [{ key: "salary", date: "2026-09-25", amount: 500 }], plan: { kind: "income", incomeId: salary.id, date: "2026-09-25" } }], today);
      const { old, next } = await formerScenario();
      await repository.updateExpense(shared.id, { scenarioIds: [old, next] }, today);

      await refused(old, /Income \d+ has booked lines/);
      expect((await repository.getExpense(shared.id)).scenarioIds).toEqual([old, next]);
      await repository.updateIncome(salary.id, { scenarioIds: [old, next] }, today);
      await refused(old, /Expense \d+ has booked lines/);
      await repository.updateExpense(phone.id, { scenarioIds: [old, next] }, today);
      await repository.deleteScenario(old);
      expect((await repository.getExpense(phone.id)).scenarioIds).toEqual([next]);
      expect(await repository.listBookedLines()).toHaveLength(2);
    });

    test("an income a transfer takes its amount from", async () => {
      const { old, scenarioIds } = await formerScenario();
      const salary = await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), scenarioIds });
      await repository.putSettings({ transfers: [{ name: "Vast", cycle: monthly(25), amount: { income: salary.id } }] });
      await refused(old, /linked to a transfer/);
    });

    test("a pot with top-ups stays; without them its spendings lose it", async () => {
      const { old, scenarioIds } = await formerScenario();
      const pot = await repository.createPot({ name: "Tech", amountPerTerm: 10, from: "2026-09-01", scenarioIds }, today);
      const spending = await repository.createSpending({ date: "2026-10-02", amount: 5, description: "Kabel", potId: pot.id }, today);
      const topUp = await repository.createPotTopUp({ potId: pot.id, date: "2026-10-03", amount: 50, description: "Bijstorting" }, today);
      await refused(old, /has top-ups/);
      expect((await repository.getSpending(spending.id)).potId).toBe(pot.id);
      await repository.deletePotTopUp(topUp.id);
      await repository.deleteScenario(old);
      expect(await repository.listPots()).toEqual([]);
      expect((await repository.getSpending(spending.id)).potId).toBeNull();
    });

    test("a savings account loses the scenario, or blocks when it has no other", async () => {
      const { old, next, scenarioIds } = await formerScenario();
      const account = await repository.createSavingsAccount({ name: "Buffer", scenarioIds }, today);
      await refused(old, /only in this scenario/);
      await repository.updateSavingsAccount(account.id, { scenarioIds: [old, next] });
      await repository.deleteScenario(old);
      expect((await repository.getSavingsAccount(account.id)).scenarioIds).toEqual([next]);
    });
  });

  test.skipIf(!["debug", "info"].includes(env.LOG_LEVEL))("booking logs ids and counts, never keys, amounts or descriptions", async () => {
    const info = spyOn(console, "log").mockImplementation(() => undefined);
    try {
      const [booked] = await repository.book(
        [{ lines: [{ key: "secret-key", date: "2026-10-05", amount: -20 }], spending: { date: "2026-10-05", amount: 20, description: "Telefoon" } }],
        today,
      );
      await repository.rebook({ keys: ["secret-key"], booking: { plan: { kind: "fixed" } } }, today);
      await repository.deleteBookedLine("secret-key");
      const logged = info.mock.calls.map(([line]) => String(line));
      expect(logged).toEqual([
        `[info] repository: lines booked {"lines":1,"to":[{"target":"spending","id":${booked!.id},"lines":1}]}`,
        `[info] repository: lines rebooked {"lines":1,"from":[{"target":"spending","id":${booked!.id},"lines":1}],"to":[{"target":"plan fixed","id":null,"lines":1}]}`,
        '[info] repository: line unbooked {"date":"2026-10-05","from":[{"target":"plan fixed","id":null,"lines":1}]}',
      ]);
    } finally {
      info.mockRestore();
    }
  });

  test("savings accounts: first checkpoint, latest one is the balance, deleted with the account", async () => {
    const [real] = await repository.listScenarios();
    const account = await repository.createSavingsAccount(
      {
        name: "Studie",
        until: "2027-06",
        withdrawals: [{ name: "Fee", amount: 200, date: "2027-01-01" }],
        scenarioIds: [real.id],
        balance: { amount: 1000, date: "2026-10-01" },
      },
      today,
    );
    expect(account).toMatchObject({ name: "Studie", until: "2027-06", balance: { amount: 1000, date: "2026-10-01", time: null } });
    await repository.createBalance({ account: "savings", savingsAccountId: account.id, amount: 900, date: "2026-10-20" }, today);
    expect((await repository.getSavingsAccount(account.id)).balance?.amount).toBe(900);
    await expect(repository.createBalance({ account: "savings", savingsAccountId: 99, amount: 1 }, today)).rejects.toThrow(HttpError);
    await repository.deleteSavingsAccount(account.id);
    expect(await repository.listSavingsAccounts()).toEqual([]);
    expect(await repository.listBalances({ account: "savings" })).toEqual([]);
  });

  test("latest checkpoint: without a time is the end of the day", async () => {
    const account = await repository.createSavingsAccount({ name: "Buffer", balance: { amount: 100, date: "2026-10-20" } }, today);
    await repository.createBalance({ account: "savings", savingsAccountId: account.id, amount: 300, date: "2026-10-20", time: "10:00" }, today);
    expect((await repository.getSavingsAccount(account.id)).balance).toEqual({ amount: 100, date: "2026-10-20", time: null });
    expect((await repository.listBalances({ account: "savings" })).map((b) => b.amount)).toEqual([100, 300]);
  });

  test("savings accounts: IBAN normalized and unique", async () => {
    const buffer = await repository.createSavingsAccount(savingsAccountCreate.parse({ name: "Buffer", iban: "nl91 abna 0417 1643 00" }), today);
    expect(buffer.iban).toBe("NL91ABNA0417164300");
    await expect(repository.createSavingsAccount(savingsAccountCreate.parse({ name: "Vakantie", iban: "NL91ABNA0417164300" }), today)).rejects.toThrow("IBAN");
    const holiday = await repository.createSavingsAccount({ name: "Vakantie" }, today);
    await expect(repository.updateSavingsAccount(holiday.id, { iban: "NL91ABNA0417164300" })).rejects.toThrow("IBAN");
    expect((await repository.updateSavingsAccount(buffer.id, { iban: null })).iban).toBeNull();
  });

  test("bookings: savings transfers on both accounts, once; deleting one frees its lines", async () => {
    const buffer = await repository.createSavingsAccount(
      { name: "Buffer", iban: "NL91ABNA0417164300", balance: { amount: 1000, date: "2026-10-01" } },
      today,
    );
    await repository.createBalance({ account: "current", amount: 100, date: "2026-10-01" }, today);
    const line = (key: string, date: string, amount: number) => ({ key, date, amount });
    const [fromSavings, toSavings] = await repository.book(
      [
        { lines: [line("a", "2026-10-05", 60), line("b", "2026-10-05", 40)], savings: { account: "buffer", description: "Opnemen" } },
        { lines: [line("c", "2026-10-10", -30)], savings: { account: "NL91 ABNA 0417 1643 00", description: "Sparen", time: "12:00" } },
      ],
      today,
    );
    expect(fromSavings).toEqual({
      id: fromSavings!.id,
      savingsAccountId: buffer.id,
      date: "2026-10-05",
      time: null,
      amount: 100,
      description: "Opnemen",
      note: null,
    });
    expect(toSavings).toMatchObject({ amount: -30, time: "12:00" });
    expect((await repository.listBookedLines()).map((l) => l.savingsTransferId)).toEqual([fromSavings!.id, fromSavings!.id, toSavings!.id]);
    await expect(repository.book([{ lines: [line("a", "2026-10-05", 60)], skip: "x" }], today)).rejects.toThrow("Al geboekt");
    await expect(repository.book([{ lines: [line("d", "2026-10-05", 1)], savings: { account: "Vakantie", description: "x" } }], today)).rejects.toThrow(
            "[0].savings.account",
          );
    await expect(repository.deleteBookedLine("c")).rejects.toThrow("savings transfer");

    const current = await repository.reconcile("current", null, parseDay("2026-10-01"), today, today);
    expect(current.expected).toBe(10000 + 10000 - 3000);
    expect(current.since.map((c) => [c.kind, c.name, c.amount])).toEqual([
      ["fromSavings", "Buffer: Opnemen", 10000],
      ["toSavings", "Buffer: Sparen", -3000],
    ]);
    const savings = await repository.reconcile("savings", buffer.id, parseDay("2026-10-01"), today, today);
    expect(savings.expected).toBe(100000 - 10000 + 3000);
    expect(savings.since.map((c) => c.kind)).toEqual(["toCurrent", "fromCurrent"]);
    expect((await repository.getSavingsAccount(buffer.id)).transfers.map((t) => t.amount)).toEqual([-30, 100]);

    await repository.deleteSavingsTransfer(fromSavings!.id);
    expect((await repository.listBookedLines()).map((l) => l.key)).toEqual(["c"]);
    await repository.deleteSavingsAccount(buffer.id);
    expect(await repository.listBookedLines()).toEqual([]);
    expect(await repository.listSavingsTransfers()).toEqual([]);
  });

  test("rebook: an old skipped line becomes a savings transfer, a spending's lines move together", async () => {
    const buffer = await repository.createSavingsAccount({ name: "Buffer" }, today);
    await insertSkipped("own", "2026-10-03", -10000);
    const line = (key: string, amount: number) => ({
      key,
      date: "2026-10-03",
      amount,
    });
    const [beer] = await repository.book(
      [
        {
          lines: [line("beer", -5), line("beer2", -1)],
          spending: { description: "Bier", amount: 6 },
        },
      ],
      today,
    );
    expect(await repository.countSkippedLines()).toBe(1);

    await expect(repository.rebook(
              { keys: ["nope"], booking: { plan: { kind: "fixed" } } },
              today,
            )).rejects.toThrow("not booked: nope");
    await expect(repository.rebook(
              {
                keys: ["own"],
                booking: { savings: { account: 99, description: "x" } },
              },
              today,
            )).rejects.toThrow("booking.savings.account");
    const transfer = await repository.rebook(
      {
        keys: ["own"],
        booking: { savings: { account: "Buffer", description: "Sparen" } },
      },
      today,
    );
    expect(transfer).toMatchObject({
      savingsAccountId: buffer.id,
      date: "2026-10-03",
      amount: -100,
      description: "Sparen",
    });
    expect(
      (await repository.listBookedLines()).find((l) => l.key === "own"),
    ).toMatchObject({ skip: null, savingsTransferId: transfer!.id });
    expect(await repository.countSkippedLines()).toBe(0);

    // Another line of the same spending must come along.
    await expect(repository.rebook(
              { keys: ["beer"], booking: { plan: { kind: "fixed" } } },
              today,
            )).rejects.toThrow(`line beer2 also belongs to spending ${beer!.id}`);
    // Atomic: a bad new booking keeps the old one.
    await expect(repository.rebook(
              {
                keys: ["beer", "beer2"],
                booking: { spending: { description: "x", amount: 6, outingId: 99 } },
              },
              today,
            )).rejects.toThrow("booking.spending.outingId");
    expect(await repository.listSpendings()).toHaveLength(1);
    const coffee = await repository.rebook(
      {
        keys: ["beer", "beer2"],
        booking: { spending: { description: "Koffie", amount: 6 } },
      },
      today,
    );
    expect((await repository.listSpendings()).map((s) => s.description)).toEqual([
      "Koffie",
    ]);
    expect(
      (await repository
        .listBookedLines())
        .filter((l) => l.spendingId === coffee!.id)
        .map((l) => l.key),
    ).toEqual(["beer", "beer2"]);

    // The transfer goes when its line is rebooked; a plan link returns null.
    expect(
      await repository.rebook(
        { keys: ["own"], booking: { plan: { kind: "fixed" } } },
        today,
      ),
    ).toBeNull();
    expect(await repository.listSavingsTransfers()).toEqual([]);
    expect(
      (await repository.listBookedLines()).find((l) => l.key === "own"),
    ).toMatchObject({ plan: { kind: "fixed" }, savingsTransferId: null });
  });

  test("reconcile a savings account: planned withdrawals only after today", async () => {
    const buffer = await repository.createSavingsAccount(
      {
        name: "Vakantie",
        withdrawals: [
          { name: "Geweest", amount: 100, date: "2026-10-10" },
          { name: "Vandaag", amount: 100, date: "2026-10-25" },
          { name: "Straks", amount: 100, date: "2026-11-10" },
        ],
        balance: { amount: 1000, date: "2026-10-01" },
      },
      today,
    );
    expect((await repository.reconcile("savings", buffer.id, today, today, today)).expected).toBe(100000);
    const ahead = await repository.reconcile("savings", buffer.id, today, parseDay("2026-11-30"), today);
    expect(ahead.since.map((c) => c.name)).toEqual(["Straks"]);
    expect(ahead.expected).toBe(90000);
  });

  test("checkpoints can't be in the future", async () => {
    await expect(repository.createBalance({ account: "current", amount: 1, date: "2026-10-26" }, today)).rejects.toThrow(HttpError);
  });

  test("reconcile the current account: plan, spendings and the checkpoint before", async () => {
    await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(20), main: true });
    await repository.createSpending({ date: "2026-10-21", time: "13:00", amount: 30, description: "Lunch" }, today);
    await repository.createSpending({ date: "2026-10-21", time: "20:00", amount: 10, description: "Drinken" }, today);
    await repository.createBalance({ account: "current", amount: 100, date: "2026-10-19" }, today);
    await repository.createBalance({ account: "current", amount: 560, date: "2026-10-21", time: "18:00" }, today);
    const result = await repository.reconcile("current", null, parseDay("2026-10-18"), today, today);
    expect(result.checkpoints.map((c) => [c.amount, c.expected])).toEqual([
      [10000, null],
      [56000, 57000],
    ]);
    expect(result.expected).toBe(55000);
    expect(result.days[0]?.balance).toBeNull();
  });

  test("plan links: item active in the real scenario, a real occurrence, the right sign", async () => {
    const other = await repository.createScenario({ name: "Ander huis" });
    const salary = await repository.createIncome({
      name: "Salaris",
      amount: 500,
      cycle: monthly(25),
      main: true,
    });
    const phone = await repository.createExpense({
      name: "Telefoon",
      amount: 20,
      cycle: monthly(10),
      account: "current",
    });
    const insurance = await repository.createExpense({
      name: "Verzekering",
      amount: 30,
      cycle: monthly(5),
      account: "fixed",
    });
    const old = await repository.createIncome({
      name: "Oud",
      amount: 1,
      cycle: monthly(1),
      active: false,
    });
    const elsewhere = await repository.createIncome({
      name: "Daar",
      amount: 1,
      cycle: monthly(1),
      scenarioIds: [other.id],
    });
    await repository.putSettings({
      transfers: [
        { name: "Naar vaste lasten", cycle: monthly(26), amount: 20 },
      ],
    });
    const book = async (amount: number, plan: PlanBooking) =>
      await repository.book(
        [{ lines: [{ key: "x", date: "2026-10-10", amount }], plan }],
        today,
      );

    await expect(book(500, { kind: "income", incomeId: 99, date: "2026-09-25" })).rejects.toThrow("[0].plan.incomeId: income 99 does not exist");
    await expect(book(1, { kind: "income", incomeId: old.id, date: "2026-10-01" })).rejects.toThrow(`income ${old.id} is inactive`);
    await expect(book(1, { kind: "income", incomeId: elsewhere.id, date: "2026-10-01" })).rejects.toThrow("not in the real scenario");
    await expect(book(500, { kind: "income", incomeId: salary.id, date: "2026-10-24" })).rejects.toThrow(
            `[0].plan.date: 2026-10-24 is not a day of income ${salary.id} (Salaris); nearest: 2026-09-25, 2026-10-25, 2026-11-25`,
          );
    await expect(book(-500, { kind: "income", incomeId: salary.id, date: "2026-10-25" })).rejects.toThrow(
            "[0].lines[0].amount: -500 doesn't fit income, which is money in (positive)",
          );
    await expect(book(-30, {
              kind: "expense",
              expenseId: insurance.id,
              date: "2026-10-05",
            })).rejects.toThrow("fixed-costs account");
    await expect(book(20, { kind: "expense", expenseId: phone.id, date: "2026-10-10" })).rejects.toThrow("money out");
    await expect(book(20, { kind: "refund", expenseId: phone.id, date: "2026-10-10" })).rejects.toThrow(
            `is not a refund day (the day before a due day) of expense ${phone.id} (Telefoon); nearest: 2026-09-09, 2026-10-09, 2026-11-09`,
          );
    await expect(book(-20, { kind: "transfer", transfer: "Sparen", date: "2026-10-26" })).rejects.toThrow(
            'no transfer "Sparen" in the settings; there are "Naar vaste lasten"',
          );
    await expect(book(-20, {
              kind: "transfer",
              transfer: "Naar vaste lasten",
              date: "2026-10-25",
            })).rejects.toThrow("nearest: 2026-09-26, 2026-10-26");
    expect(await repository.listBookedLines()).toEqual([]);

    expect(
      await book(20, { kind: "refund", expenseId: phone.id, date: "2026-10-09" }),
    ).toEqual([null]);
    expect((await repository.listBookedLines())[0].plan).toEqual({
      kind: "refund",
      expenseId: phone.id,
      date: "2026-10-09",
    });

    // A reversal (refunded incasso) may link the same occurrence, as long as the total still goes the right way.
    const due = { kind: "expense", expenseId: phone.id, date: "2026-10-10" } as const;
    const bookLine = async (key: string, amount: number) =>
      await repository.book([{ lines: [{ key, date: "2026-10-12", amount }], plan: due }], today);
    await bookLine("paid", -20);
    expect(await bookLine("reversed", 20)).toEqual([null]);
    await expect(bookLine("too-much", 5)).rejects.toThrow(
            "with the lines already linked this expense adds up to 5, but it is money out (negative)",
          );

    // Linked items can't go; deactivating is fine.
    await expect(repository.deleteExpense(phone.id)).rejects.toThrow(
            "has booked lines linked",
          );
    await repository.updateExpense(phone.id, { active: false }, today);
    await expect(repository.replaceConfig({ ...await repository.getConfig(), expenses: [] }, today)).rejects.toThrow("has booked lines linked");
    await repository.book(
      [
        {
          lines: [{ key: "t", date: "2026-10-26", amount: -20 }],
          plan: {
            kind: "transfer",
            transfer: "Naar vaste lasten",
            date: "2026-10-26",
          },
        },
      ],
      today,
    );
    await expect(repository.putSettings({
              transfers: [{ name: "Anders", cycle: monthly(26), amount: 20 }],
            })).rejects.toThrow('Transfer "Naar vaste lasten" has booked lines linked');
    await repository.deleteBookedLine("t");
    await repository.putSettings({
      transfers: [{ name: "Anders", cycle: monthly(26), amount: 20 }],
    });
  });

  test("expense bounds: links outside them are rejected, and new bounds can't drop linked occurrences", async () => {
    const phone = await repository.createExpense({
      name: "Telefoon",
      amount: 20,
      cycle: monthly(10),
      account: "current",
      from: "2026-10-10",
      until: "2026-12-10",
    });
    expect(await repository.getExpense(phone.id)).toMatchObject({ from: "2026-10-10", until: "2026-12-10" });
    const book = async (key: string, amount: number, plan: PlanBooking) =>
      await repository.book([{ lines: [{ key, date: plan.kind === "fixed" ? "2026-10-10" : plan.date, amount }], plan }], today);

    // The refund the day before `from` never happened; the payment on `from` did.
    await expect(book("r", 20, { kind: "refund", expenseId: phone.id, date: "2026-10-09" })).rejects.toThrow(
            `[0].plan.date: 2026-10-09 is outside expense ${phone.id} (Telefoon), which runs from 2026-10-10 until 2026-12-10`,
          );
    await expect(book("p", -20, { kind: "expense", expenseId: phone.id, date: "2027-01-10" })).rejects.toThrow(
            "is outside expense",
          );
    await book("p", -20, { kind: "expense", expenseId: phone.id, date: "2026-10-10" });
    await book("r", 20, { kind: "refund", expenseId: phone.id, date: "2026-11-09" });

    await expect(repository.updateExpense(phone.id, { from: "2026-11-01" }, today)).rejects.toThrow(
            `Expense ${phone.id} has booked lines linked to 2026-10-10 (expense), outside from 2026-11-01 until 2026-12-10`,
          );
    await expect(repository.updateExpense(phone.id, { until: "2026-11-08" }, today)).rejects.toThrow(
            "linked to 2026-11-09 (refund)",
          );
    await expect(repository.updateExpense(phone.id, { from: "2027-01-01" }, today)).rejects.toThrow(
            "until: 2026-12-10 is before from 2027-01-01",
          );
    const config = await repository.getConfig();
    await expect(repository.replaceConfig({
              ...config,
              expenses: config.expenses.map((item) => ({ ...item, until: "2026-10-31" })),
            }, today)).rejects.toThrow("expenses[0]: Expense");
    expect((await repository.getExpense(phone.id)).until).toBe("2026-12-10");

    // Widening or clearing is fine.
    expect(await repository.updateExpense(phone.id, { from: null, until: "2026-11-09" }, today)).toMatchObject({
      from: null,
      until: "2026-11-09",
    });
  });

  test("reconcile: linked lines replace their planned occurrence on both accounts", async () => {
    const salary = await repository.createIncome({
      name: "Salaris",
      amount: 500,
      cycle: monthly(20),
      main: true,
    });
    const phone = await repository.createExpense({
      name: "Telefoon",
      amount: 20,
      cycle: monthly(15),
      account: "current",
    });
    await repository.putSettings({
      transfers: [
        { name: "Naar vaste lasten", cycle: monthly(21), amount: 20 },
      ],
    });
    await repository.createBalance(
      { account: "current", amount: 100, date: "2026-10-01" },
      today,
    );
    await repository.createBalance(
      { account: "fixed", amount: 50, date: "2026-10-01" },
      today,
    );
    const line = (key: string, date: string, amount: number) => ({
      key,
      date,
      amount,
    });
    await repository.book(
      [
        {
          lines: [line("s", "2026-10-21", 500)],
          plan: { kind: "income", incomeId: salary.id, date: "2026-10-20" },
        },
        {
          lines: [line("p1", "2026-10-15", -19.5)],
          plan: { kind: "expense", expenseId: phone.id, date: "2026-10-15" },
        },
        {
          lines: [line("r", "2026-10-14", 20)],
          plan: { kind: "refund", expenseId: phone.id, date: "2026-10-14" },
        },
        { lines: [line("f", "2026-10-22", -5)], plan: { kind: "fixed" } },
      ],
      today,
    );
    // A second line to the same occurrence, in a separate booking.
    await repository.book(
      [
        {
          lines: [line("p2", "2026-10-16", -0.3)],
          plan: { kind: "expense", expenseId: phone.id, date: "2026-10-15" },
        },
      ],
      today,
    );
    await repository.createBalance(
      { account: "current", amount: 560, date: "2026-10-23" },
      today,
    );

    const current = await repository.reconcile(
      "current",
      null,
      parseDay("2026-10-01"),
      today,
      today,
    );
    const changes = current.checkpoints[1].changes;
    expect(
      changes.map((c) => [c.name, c.kind, c.amount, c.planned ?? false]),
    ).toEqual([
      ["Telefoon", "refund", 2000, false],
      ["Telefoon", "expense", -1950, false],
      ["Telefoon", "expense", -30, false],
      ["Naar vaste lasten", "transfer", -2000, true],
      ["Salaris", "income", 50000, false],
      ["Vaste lastenrekening", "unplannedTransfer", -500, false],
    ]);
    expect(changes[1].plan).toEqual({
      day: parseDay("2026-10-15"),
      amount: -2000,
      real: -1980,
    });
    expect(changes[4].plan).toEqual({
      day: parseDay("2026-10-20"),
      amount: 50000,
      real: 50000,
    });
    // 100 + 20 - 19.80 + 500 - 20 - 5 = 575.20
    expect(current.checkpoints[1].expected).toBe(57520);
    expect(current.checkpoints[1].difference).toBe(56000 - 57520);

    const fixed = await repository.reconcile(
      "fixed",
      null,
      parseDay("2026-10-01"),
      today,
      today,
    );
    expect(
      fixed.since.map((c) => [c.kind, c.amount, c.planned ?? false]),
    ).toEqual([
      ["refund", -2000, false],
      ["transfer", 2000, true],
      ["unplannedTransfer", 500, false],
    ]);
    expect(fixed.expected).toBe(5000 - 2000 + 2000 + 500);
  });

  test("excluded categories: stored, editable, counted out of insights only", async () => {
    const lent = await repository.createCategory({
      name: "Voorgeschoten",
      excluded: true,
    });
    expect(lent).toMatchObject({ name: "Voorgeschoten", excluded: true });
    const food = (await repository
      .listCategories())
      .find((c) => c.name !== "Voorgeschoten")!;
    expect(food.excluded).toBe(false);
    expect(
      await repository.updateCategory(food.id, { excluded: true }),
    ).toMatchObject({ name: food.name, excluded: true });
    expect(
      await repository.updateCategory(food.id, {
        name: "Boodschappen",
        excluded: false,
      }),
    ).toEqual({ id: food.id, name: "Boodschappen", excluded: false });
    await expect(repository.updateCategory(999, { excluded: true })).rejects.toThrow(
            "not found",
          );

    await repository.createBalance(
      { account: "current", amount: 100, date: "2026-10-01" },
      today,
    );
    await repository.createSpending(
      {
        date: "2026-10-02",
        amount: 30,
        description: "Concertkaartje",
        categoryId: lent.id,
      },
      today,
    );
    await repository.createSpending(
      {
        date: "2026-10-02",
        amount: 10,
        description: "Lunch",
        categoryId: food.id,
      },
      today,
    );
    const spendings = await repository.listSpendings();
    expect(
      counted(spendings, await repository.listCategories()).map((s) => s.description),
    ).toEqual(["Lunch"]);
    // Balances keep them.
    expect(
      (await repository.reconcile(
        "current",
        null,
        parseDay("2026-10-01"),
        today,
        today,
      )).expected,
    ).toBe(10000 - 4000);
  });

  test("missing records give 404", async () => {
    await expect(repository.updateExpense(42, { amount: 1 }, today)).rejects.toThrow(HttpError);
    await expect(repository.deleteIncome(42)).rejects.toThrow(HttpError);
  });

  test("replaceConfig updates by id, inserts new and deletes missing", async () => {
    const keep = await repository.createExpense({ name: "Sport", amount: 30.5, cycle: monthly(1), account: "fixed" });
    await repository.createExpense({ name: "Weg", amount: 1, cycle: monthly(1), account: "fixed" });
    await repository.replaceConfig({
      settings: { transfers: [{ name: "T", cycle: monthly(25), amount: 300 }] },
      incomes: [{ name: "Salaris", amount: 500, cycle: monthly(25), main: true }],
      expenses: [
        { id: keep.id, name: "Sport plus", amount: 35, cycle: monthly(1), account: "fixed" },
        { name: "Streaming", amount: 10, cycle: monthly(1), account: "fixed" },
      ],
    }, today);
    const config = await repository.getConfig();
    expect(config.settings.transfers[0]?.amount).toBe(300);
    expect(config.expenses.map((e) => [e.id === keep.id, e.name])).toEqual([
      [true, "Sport plus"],
      [false, "Streaming"],
    ]);
    expect(config.incomes).toHaveLength(1);
  });

  test("replaceConfig with an unknown id changes nothing", async () => {
    await repository.createExpense({ name: "Sport", amount: 30.5, cycle: monthly(1), account: "fixed" });
    await expect(repository.replaceConfig({
              settings: { transfers: [{ name: "T", cycle: monthly(25), amount: "auto" }] },
              incomes: [],
              expenses: [{ id: 999, name: "X", amount: 1, cycle: monthly(1), account: "fixed" }],
            }, today)).rejects.toThrow("expenses[0].id");
    expect((await repository.listExpenses()).map((e) => e.name)).toEqual(["Sport"]);
  });

  test("overview uses active items and the latest balance up to that day", async () => {
    await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    await repository.createExpense({ name: "Telefoon", amount: 20, cycle: monthly(16), account: "fixed" });
    await repository.createExpense({ name: "Oud", amount: 99, cycle: monthly(16), account: "fixed", active: false });
    await repository.createBalance({ account: "current", amount: 100, date: "2026-10-25" }, today);
    await repository.createBalance({ account: "current", amount: 999, date: "2026-10-30" }, parseDay("2026-10-30"));
    const o = await repository.overview(today);
    expect(o.expenses.map((line) => line.name)).toEqual(["Telefoon"]);
    expect(o.current?.balance).toBe(10000);
    expect(o.fixed).toBeUndefined();
  });

  test("a transfer takes a whole income; that income can't be deleted", async () => {
    const bijbaan = await repository.createIncome({ name: "Bijbaan", amount: 100, cycle: monthly(20) });
    await repository.createExpense({ name: "Huur", amount: 150, cycle: monthly(28), account: "current" });
    await expect(repository.putSettings({ transfers: [{ name: "X", cycle: monthly(21), amount: { income: 999 } }] })).rejects.toThrow("income 999 does not exist");
    await repository.putSettings({
      transfers: [
        { name: "Na bijbaan", cycle: monthly(21), amount: { income: bijbaan.id } },
        { name: "Rest", cycle: monthly(25), amount: "auto" },
      ],
    });
    expect((await repository.transfers(today)).map((t) => [t.name, t.amount])).toEqual([
      ["Na bijbaan", 10000],
      ["Rest", 5000],
    ]);
    await expect(repository.deleteIncome(bijbaan.id)).rejects.toThrow("linked to a transfer");
  });

  test("default categories are seeded", async () => {
    expect((await repository.listCategories()).map((c) => c.name)).toEqual([
      "Drinken",
      "Eten",
      "Overig",
      "Tech/opleiding",
      "Tickets",
      "Vervoer",
    ]);
  });

  test("spending takes the counterparty's category unless given", async () => {
    const drinks = (await repository.listCategories()).find((c) => c.name === "Drinken")!;
    const food = (await repository.listCategories()).find((c) => c.name === "Eten")!;
    const cafe = await repository.createCounterparty(
      counterpartyCreate.parse({
        name: "Café",
        ibans: ["nl91 abna 0417 1643 00"],
        names: ["Café Centrum"],
        categoryId: drinks.id,
      }),
    );
    expect(cafe).toMatchObject({ ibans: ["NL91ABNA0417164300"], names: ["café centrum"], handling: "ask" });
    const party = await repository.createOuting({ name: "Verjaardag", date: "2026-11-07" });
    const beer = await repository.createSpending(
      { description: "Bier", amount: 12.5, counterpartyId: cafe.id, outingId: party.id },
      today,
    );
    expect(beer).toMatchObject({ categoryId: drinks.id, date: "2026-10-25", amount: 12.5 });
    const fries = await repository.createSpending(
      { description: "Friet", amount: 8, counterpartyId: cafe.id, categoryId: food.id, outingId: party.id },
      today,
    );
    expect(fries.categoryId).toBe(food.id);
    expect(await repository.listSpendings({ outingId: party.id })).toHaveLength(2);
  });

  test("a multi-day outing's last day needs a date before it, also merged on PATCH", async () => {
    const trip = await repository.createOuting({ name: "Citytrip", date: "2026-10-17", endDate: "2026-10-21" });
    expect(trip).toMatchObject({ date: "2026-10-17", endDate: "2026-10-21" });
    expect((await repository.createOuting({ name: "Festival", date: "2026-07-04", endDate: "2026-07-04" })).endDate).toBeNull();
    expect((await repository.createOuting({ name: "Kroegavond", date: "2026-07-04" })).endDate).toBeNull();
    await expect(repository.createOuting({ name: "Kamp", endDate: "2026-07-04" })).rejects.toThrow("endDate: needs a date");
    await expect(repository.createOuting({ name: "Kamp", date: "2026-07-04", endDate: "2026-07-01" })).rejects.toThrow(
            "endDate: 2026-07-01 is before date 2026-07-04",
          );

    await expect(repository.updateOuting(trip.id, { date: null })).rejects.toThrow("endDate: needs a date");
    await expect(repository.updateOuting(trip.id, { date: "2026-10-22" })).rejects.toThrow("is before date 2026-10-22");
    expect(await repository.updateOuting(trip.id, { date: "2026-10-18" })).toMatchObject({
      date: "2026-10-18",
      endDate: "2026-10-21",
    });
    expect((await repository.updateOuting(trip.id, { endDate: "2026-10-18" })).endDate).toBeNull();
    expect((await repository.updateOuting(trip.id, { endDate: "2026-10-20" })).endDate).toBe("2026-10-20");
    expect(await repository.updateOuting(trip.id, { name: "Citytrip!" })).toMatchObject({ endDate: "2026-10-20" });
    expect(await repository.updateOuting(trip.id, { date: null, endDate: null })).toMatchObject({ date: null, endDate: null });
  });

  test("deleting an outing or category keeps its spendings", async () => {
    const category = await repository.createCategory({ name: "Tijdelijk" });
    const outing = await repository.createOuting({ name: "Kroegavond" });
    const spending = await repository.createSpending(
      { description: "Bier", amount: 6, date: "2026-11-03", categoryId: category.id, outingId: outing.id },
      today,
    );
    await repository.deleteOuting(outing.id);
    await repository.deleteCategory(category.id);
    expect(await repository.getSpending(spending.id)).toMatchObject({ outingId: null, categoryId: null });
  });

  test("unknown references and duplicates are rejected", async () => {
    await expect(repository.createSpending({ description: "X", amount: 1, outingId: 99 }, today)).rejects.toThrow("outingId");
    await expect(repository.createCategory({ name: "Eten" })).rejects.toThrow("already exists");
    const a = await repository.createCounterparty({ name: "A", ibans: ["NL91ABNA0417164300"], names: ["shop"] });
    await expect(repository.createCounterparty({ name: "B", ibans: ["NL91ABNA0417164300"] })).rejects.toThrow("hoort al bij A");
    await expect(repository.createCounterparty({ name: "B", names: ["shop"] })).rejects.toThrow("hoort al bij A");
    expect((await repository.listCounterparties()).map((c) => c.name)).toEqual(["A"]);
    // Replacing its own aliases is fine; omitted kinds stay.
    expect(await repository.updateCounterparty(a.id, { names: ["shop", "shop 2"] })).toMatchObject({
      ibans: ["NL91ABNA0417164300"],
      names: ["shop", "shop 2"],
    });
    await repository.deleteCounterparty(a.id);
    expect((await repository.createCounterparty({ name: "B", names: ["shop"] })).names).toEqual(["shop"]);
  });

  test("bookings: lines become a spending or a plan item, once; skipping is gone", async () => {
    const line = (key: string, amount: number) => ({
      key,
      date: "2026-11-01",
      amount,
    });
    await expect(repository.book(
              [{ lines: [line("c", -30)], skip: "Vaste lasten" }],
              today,
            )).rejects.toThrow("[0].skip: skipping is no longer possible");
    const [beer, gym] = await repository.book(
      [
        {
          lines: [line("a", -3.5), line("b", -2)],
          spending: { description: "Bier", amount: 5.5, date: "2026-10-31" },
        },
        { lines: [line("c", -30)], plan: { kind: "fixed" } },
      ],
      today,
    );
    expect(beer).toMatchObject({ amount: 5.5, date: "2026-10-31" });
    expect(gym).toBeNull();
    expect(await repository.listBookedLines({ from: "2026-11-01" })).toEqual([
      {
        key: "a",
        date: "2026-11-01",
        amount: -3.5,
        spendingId: beer!.id,
        oneOffIncomeId: null,
        savingsTransferId: null,
        bufferWithdrawalId: null,
        cashMovementId: null,
        potTopUpId: null,
        plan: null,
        skip: null,
      },
      {
        key: "b",
        date: "2026-11-01",
        amount: -2,
        spendingId: beer!.id,
        oneOffIncomeId: null,
        savingsTransferId: null,
        bufferWithdrawalId: null,
        cashMovementId: null,
        potTopUpId: null,
        plan: null,
        skip: null,
      },
      {
        key: "c",
        date: "2026-11-01",
        amount: -30,
        spendingId: null,
        oneOffIncomeId: null,
        savingsTransferId: null,
        bufferWithdrawalId: null,
        cashMovementId: null,
        potTopUpId: null,
        plan: { kind: "fixed" },
        skip: null,
      },
    ]);

    // All or nothing: one booked line rejects the whole batch.
    await expect(repository.book(
              [
                { lines: [line("d", -1)], plan: { kind: "fixed" } },
                { lines: [line("a", -3.5)], plan: { kind: "fixed" } },
              ],
              today,
            )).rejects.toThrow("Al geboekt: a");
    await expect(repository.book([{ lines: [line("d", -1)], spending: { description: "X", amount: 1, outingId: 99 } }], today)).rejects.toThrow(
            "outingId",
          );
    expect((await repository.listBookedLines()).map((l) => l.key)).toEqual(["a", "b", "c"]);

    // Deleting the spending frees its lines; a plan link is undone directly.
    await expect(repository.deleteBookedLine("a")).rejects.toThrow("spending");
    await repository.deleteSpending(beer!.id);
    await repository.deleteBookedLine("c");
    expect(await repository.listBookedLines()).toEqual([]);
  });

  test("bookings: lines can become a one-off income; deleting it frees them", async () => {
    const buyer = await repository.createCounterparty({ name: "Koper", handling: "income" });
    const line = (key: string, amount: number) => ({ key, date: "2026-11-02", amount });
    const [bike, beer] = await repository.book(
      [
        {
          lines: [line("a", 40)],
          income: { description: "Oude fiets verkocht", amount: 40, date: "2026-11-02", time: "10:15", counterpartyId: buyer.id },
        },
        { lines: [line("b", -4)], spending: { description: "Bier", amount: 4 } },
      ],
      today,
    );
    expect(bike).toEqual({
      id: bike!.id,
      date: "2026-11-02",
      time: "10:15",
      amount: 40,
      description: "Oude fiets verkocht",
      counterpartyId: buyer.id,
      note: null,
    });
    expect(beer).toMatchObject({ amount: 4, description: "Bier" });
    expect(await repository.listSpendings()).toHaveLength(1);
    expect((await repository.listBookedLines())[0]).toEqual({
      key: "a",
      date: "2026-11-02",
      amount: 40,
      spendingId: null,
      oneOffIncomeId: bike!.id,
      savingsTransferId: null,
      bufferWithdrawalId: null,
      cashMovementId: null,
      potTopUpId: null,
      plan: null,
      skip: null,
    });

    // All or nothing: a bad reference in an income rejects the whole batch.
    await expect(repository.book(
              [
                { lines: [line("c", 1)], plan: { kind: "fixed" } },
                {
                  lines: [line("d", 25)],
                  income: {
                    description: "Bijdrage boodschappen",
                    amount: 25,
                    counterpartyId: 99,
                  },
                },
              ],
              today,
            )).rejects.toThrow("[1].income.counterpartyId");
    expect((await repository.listBookedLines()).map((l) => l.key)).toEqual(["a", "b"]);

    await expect(repository.deleteBookedLine("a")).rejects.toThrow("one-off income");
    await repository.deleteOneOffIncome(bike!.id);
    expect((await repository.listBookedLines()).map((l) => l.key)).toEqual(["b"]);
    await expect(repository.getOneOffIncome(bike!.id)).rejects.toThrow(HttpError);
  });

  test("one-off incomes: crud, filters, order and counterparty delete", async () => {
    const family = await repository.createCounterparty({ name: "Familie" });
    const a = await repository.createOneOffIncome({ description: "Bijdrage boodschappen", amount: 25, counterpartyId: family.id }, today);
    expect(a).toMatchObject({ date: "2026-10-25", time: null, amount: 25, note: null });
    await repository.createOneOffIncome({ description: "Oude fiets verkocht", amount: 40.5, date: "2026-10-25", time: "09:00" }, today);
    await repository.createOneOffIncome({ description: "Boek verkocht", amount: 7, date: "2026-11-01" }, today);
    expect((await repository.listOneOffIncomes({ to: "2026-10-31" })).map((i) => i.description)).toEqual([
      "Oude fiets verkocht",
      "Bijdrage boodschappen",
    ]);
    expect((await repository.listOneOffIncomes({ counterpartyId: family.id })).map((i) => i.id)).toEqual([a.id]);
    expect(await repository.updateOneOffIncome(a.id, { amount: 30, note: "Voor de week" })).toMatchObject({ amount: 30, note: "Voor de week" });
    await expect(repository.updateOneOffIncome(a.id, { counterpartyId: 99 })).rejects.toThrow("counterpartyId");
    await repository.deleteCounterparty(family.id);
    expect((await repository.getOneOffIncome(a.id)).counterpartyId).toBeNull();
    await expect(repository.deleteOneOffIncome(999)).rejects.toThrow(HttpError);
  });

  test("reconcile the current account: one-off incomes before and after a checkpoint", async () => {
    await repository.createBalance({ account: "current", amount: 100, date: "2026-10-19" }, today);
    await repository.createOneOffIncome({ date: "2026-10-20", amount: 40, description: "Oude fiets verkocht" }, today);
    await repository.createSpending({ date: "2026-10-21", time: "12:00", amount: 10, description: "Lunch" }, today);
    await repository.createOneOffIncome({ date: "2026-10-21", time: "17:00", amount: 5, description: "Boek verkocht" }, today);
    await repository.createBalance({ account: "current", amount: 135, date: "2026-10-21", time: "18:00" }, today);
    await repository.createOneOffIncome({ date: "2026-10-21", time: "19:00", amount: 25, description: "Bijdrage boodschappen" }, today);
    const result = await repository.reconcile("current", null, parseDay("2026-10-19"), today, today);
    expect(result.checkpoints.map((c) => [c.amount, c.expected])).toEqual([
      [10000, null],
      [13500, 13500],
    ]);
    expect(result.since).toEqual([
      { day: parseDay("2026-10-21"), time: "19:00", name: "Bijdrage boodschappen", amount: 2500, kind: "oneOffIncome" },
    ]);
    expect(result.expected).toBe(16000);
  });

  test("spending filter by date range", async () => {
    for (const date of ["2026-10-31", "2026-11-01", "2026-11-30", "2026-12-01"]) {
      await repository.createSpending({ description: date, amount: 1, date }, today);
    }
    expect((await repository.listSpendings({ from: "2026-11-01", to: "2026-11-30" })).map((s) => s.date)).toEqual([
      "2026-11-30",
      "2026-11-01",
    ]);
  });

  test("spendings keep their time, latest first within a day, unknown time last", async () => {
    for (const time of ["19:47", null, "23:02", undefined]) {
      await repository.createSpending({ description: String(time), amount: 1, date: "2026-11-01", time }, today);
    }
    const created = await repository.createSpending({ description: "x", amount: 1, date: "2026-11-02", time: "08:15" }, today);
    expect((await repository.updateSpending(created.id, { time: null })).time).toBeNull();
    expect((await repository.listSpendings({ to: "2026-11-01" })).map((s) => s.time)).toEqual(["23:02", "19:47", null, null]);
  });
});

describe("pots and the buffer account", () => {
  const line = (key: string, date: string, amount: number) => ({ key, date, amount });

  test("pots: crud, scenarios, spendings linked by potId; deleting a pot keeps its spendings", async () => {
    const kleding = await repository.createPot({ name: "Kleding", amountPerTerm: 20 }, today);
    expect(kleding).toEqual({
      id: kleding.id,
      name: "Kleding",
      kind: "saving",
      amounts: [{ from: null, amount: 20 }],
      from: "2026-10-25",
      until: null,
      active: true,
      scenarioIds: null,
      note: null,
    });
    await expect(repository.createPot({ name: "Fiets", amountPerTerm: 15, scenarioIds: [99] }, today)).rejects.toThrow("scenario 99");
    expect(await repository.updatePot(kleding.id, { amounts: [{ from: null, amount: 12.5 }], from: "2026-09-01" }, today)).toMatchObject({
      amounts: [{ from: null, amount: 12.5 }],
      from: "2026-09-01",
    });
    await expect(repository.updatePot(999, { active: false }, today)).rejects.toThrow("Pot 999 not found");
    await expect(repository.updatePot(kleding.id, { until: "2026-08-31" }, today)).rejects.toThrow("until: 2026-08-31 is before from");

    const jas = await repository.createSpending({ description: "Jas", amount: 50, potId: kleding.id }, today);
    const snack = await repository.createSpending({ description: "Snack", amount: 2 }, today);
    expect(jas.potId).toBe(kleding.id);
    expect(snack.potId).toBeNull();
    expect((await repository.listSpendings({ potId: kleding.id })).map((s) => s.description)).toEqual(["Jas"]);
    // Pot spendings count in spending stats like any spending.
    expect(counted(await repository.listSpendings(), await repository.listCategories()).map((s) => s.description)).toEqual(["Snack", "Jas"]);
    await expect(repository.createSpending({ description: "x", amount: 1, potId: 999 }, today)).rejects.toThrow("potId: pot 999");
    await expect(repository.updateSpending(snack.id, { potId: 999 })).rejects.toThrow("potId: pot 999");

    const scenario = await repository.createScenario({ name: "Verhuizing" });
    const fiets = await repository.createPot({ name: "Fiets", amountPerTerm: 15, scenarioIds: [scenario.id] }, today);
    await repository.deleteScenario(scenario.id);
    await expect(repository.getPot(fiets.id)).rejects.toThrow("not found");

    await repository.deletePot(kleding.id);
    expect((await repository.getSpending(jas.id)).potId).toBeNull();
    expect(await repository.listPots()).toEqual([]);
  });

  test("buffer: transfers, withdrawals booked and rebooked, reconciled on both accounts; summary and free to spend", async () => {
    await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    await repository.putSettings({
      transfers: [
        { name: "Vaste lasten", cycle: monthly(25), amount: "auto" },
        { name: "Naar buffer", cycle: monthly(26), amount: "auto", account: "buffer" },
      ],
      bufferIban: "NL91 ABNA 0417 1643 00",
    });
    expect((await repository.getSettings()).bufferIban).toBe("NL91ABNA0417164300");
    const kleding = await repository.createPot({ name: "Kleding", amountPerTerm: 20, from: "2026-09-01" }, today);
    await repository.createPot({ name: "Fiets", amountPerTerm: 15, from: "2026-10-01" }, today);
    await repository.createPot({ name: "Oud", amountPerTerm: 99, from: "2026-01-01", active: false }, today);
    expect((await repository.transfers(today)).map((t) => [t.name, t.account, t.amount])).toEqual([
      ["Vaste lasten", "fixed", 0],
      ["Naar buffer", "buffer", 3500],
    ]);

    await repository.createBalance({ account: "buffer", amount: 100, date: "2026-09-20" }, today);
    const [, jas, withdrawal] = await repository.book(
      [
        { lines: [line("t", "2026-09-27", -36)], plan: { kind: "transfer", transfer: "Naar buffer", date: "2026-09-26" } },
        { lines: [line("jas", "2026-10-05", -50)], spending: { description: "Jas", amount: 50, date: "2026-10-05", potId: kleding.id } },
        { lines: [line("w", "2026-10-10", 30)], buffer: { description: "Van buffer" } },
      ],
      today,
    );
    expect(jas).toMatchObject({ potId: kleding.id });
    expect(withdrawal).toEqual({
      id: withdrawal!.id,
      date: "2026-10-10",
      time: null,
      amount: 30,
      description: "Van buffer",
      note: null,
    });
    await repository.createSpending({ description: "Sokken", amount: 10, date: "2026-10-12", potId: kleding.id }, today);
    expect((await repository.listBookedLines()).find((l) => l.key === "w")?.bufferWithdrawalId).toBe(withdrawal!.id);
    await expect(repository.book([{ lines: [line("x", "2026-10-11", -5)], buffer: { description: "x" } }], today)).rejects.toThrow(
            "[0].buffer.amount",
          );
    await expect(repository.deleteBookedLine("w")).rejects.toThrow("buffer withdrawal");

    const buffer = await repository.reconcile("buffer", null, parseDay("2026-09-20"), today, today);
    expect(buffer.since.map((c) => [c.kind, c.amount, c.planned ?? false])).toEqual([
      ["fromCurrent", 3600, false],
      ["toCurrent", -3000, false],
    ]);
    expect(buffer.expected).toBe(10000 + 3600 - 3000);
    await repository.createBalance({ account: "current", amount: 0, date: "2026-09-20" }, today);
    const current = await repository.reconcile("current", null, parseDay("2026-09-20"), today, today);
    expect(current.since.filter((c) => c.kind === "toBuffer" || c.kind === "fromBuffer").map((c) => [c.kind, c.amount])).toEqual([
      ["toBuffer", -3600],
      ["fromBuffer", 3000],
    ]);
    // The fixed-costs account doesn't see the buffer transfer.
    expect((await repository.reconcile("fixed", null, parseDay("2026-09-20"), today, today)).since).toEqual([]);

    const summary = await repository.potsSummary(today);
    expect(summary.pots.map((p) => [p.name, p.contributed, p.spent, p.balance, p.averageSpentPerTerm])).toEqual([
      ["Fiets", 30, 0, 30, 0],
      ["Kleding", 60, 60, 20, 20],
      // Inactive: paused, no contributions.
      ["Oud", 0, 0, 0, 0],
    ]);
    expect(summary.pots[1].perTerm).toMatchObject([
      { start: "2026-08-25", end: "2026-09-24", contributed: 20, toppedUp: 0, spent: 0, balance: 20, weeks: [] },
      { start: "2026-09-25", end: "2026-10-24", contributed: 20, toppedUp: 0, spent: 60, fromLeftover: 20, balance: 0, weeks: [] },
      { start: "2026-10-25", end: "2026-11-24", contributed: 20, toppedUp: 0, spent: 0, balance: 20, weeks: [] },
    ]);
    expect(summary.buffer).toEqual({
      pots: 50,
      toWithdraw: 10,
      toTransfer: 0,
      expected: 106,
      balance: { amount: 100, date: "2026-09-20", time: null },
      perTerm: 35,
    });

    // Free to spend: the buffer transfer on the 26th is a deduction, the purchases still to withdraw come back.
    await repository.createBalance({ account: "current", amount: 1000, date: "2026-10-25" }, today);
    const overview = await repository.overview(today);
    expect(overview.current?.toWithdraw).toBe(1000);
    expect(overview.current?.deductions.map((m) => [m.name, m.kind, m.amount])).toEqual([["Naar buffer", "buffer", 3500]]);
    expect(overview.current?.free).toBe(100000 - 3500 + 1000);

    // Rebook the withdrawal: the old one goes, a new one with the line's amount comes.
    const rebooked = await repository.rebook({ keys: ["w"], booking: { buffer: { description: "Terug van buffer" } } }, today);
    expect(rebooked).toMatchObject({ amount: 30, description: "Terug van buffer", date: "2026-10-10" });
    expect((await repository.listBufferWithdrawals()).map((w) => w.id)).toEqual([rebooked!.id]);
    expect((await repository.createBufferWithdrawal({ description: "Hand", amount: 5, date: "2026-10-20" }, today)).amount).toBe(5);
    await expect(repository.createBufferWithdrawal({ description: "x", amount: 5, date: "2026-11-01" }, today)).rejects.toThrow("future");
    expect((await repository.listBufferWithdrawals({ from: "2026-10-15" })).map((w) => w.description)).toEqual(["Hand"]);
    await repository.deleteBufferWithdrawal(rebooked!.id);
    expect((await repository.listBookedLines()).map((l) => l.key)).toEqual(["t", "jas"]);
    await expect(repository.deleteBufferWithdrawal(rebooked!.id)).rejects.toThrow("not found");
  });

  test("config round trip keeps pots and the buffer IBAN; without pots they stay, settings PUT keeps the IBAN", async () => {
    await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    await repository.putSettings({
      transfers: [{ name: "Naar buffer", cycle: monthly(26), amount: "auto", account: "buffer" }],
      bufferIban: "NL91ABNA0417164300",
    });
    const kleding = await repository.createPot({ name: "Kleding", amountPerTerm: 20, from: "2026-09-01" }, today);
    const fiets = await repository.createPot({ name: "Fiets", amountPerTerm: 15, from: "2026-10-01" }, today);
    const jas = await repository.createSpending({ description: "Fietsbel", amount: 5, potId: fiets.id }, today);

    const config = await repository.getConfig();
    expect(config.settings.bufferIban).toBe("NL91ABNA0417164300");
    expect(config.pots?.map((p) => p.name)).toEqual(["Kleding", "Fiets"]);
    await repository.replaceConfig(configSchema.parse(JSON.parse(JSON.stringify(config))), today);
    expect(await repository.getConfig()).toEqual(config);

    await repository.replaceConfig({ settings: { transfers: config.settings.transfers }, incomes: config.incomes, expenses: [] }, today);
    expect(await repository.getConfig()).toEqual(config);

    await repository.replaceConfig(
      {
        ...config,
        pots: [{ id: kleding.id, name: "Kleding", amountPerTerm: 25, from: "2026-09-01" }, { name: "Vakantie", amountPerTerm: 10 }],
      },
      today,
    );
    expect((await repository.listPots()).map((p) => [p.name, p.amounts, p.from])).toEqual([
      ["Kleding", [{ from: null, amount: 25 }], "2026-09-01"],
      ["Vakantie", [{ from: null, amount: 10 }], "2026-10-25"],
    ]);
    expect((await repository.getSpending(jas.id)).potId).toBeNull();
    await expect(repository.replaceConfig({ ...config, pots: [{ id: 999, name: "x", amountPerTerm: 1 }] }, today)).rejects.toThrow(
            "pots[0].id",
          );

    await repository.putSettings({ transfers: config.settings.transfers });
    expect((await repository.getSettings()).bufferIban).toBe("NL91ABNA0417164300");
    await repository.putSettings({ transfers: config.settings.transfers, bufferIban: null });
    expect((await repository.getSettings()).bufferIban).toBeNull();
  });
});

describe("cash", () => {
  const line = (key: string, date: string, amount: number) => ({ key, date, amount });

  test("a bank line booked as cash becomes a withdrawal, counts as toCash; cash spendings stay off the current account", async () => {
    await repository.createBalance({ account: "current", amount: 100, date: "2026-10-01" }, today);
    const [withdrawal, card] = await repository.book(
      [
        { lines: [line("atm", "2026-10-05", -20)], cash: { description: "Pinautomaat" } },
        { lines: [line("card", "2026-10-06", -5)], spending: { description: "Snack", amount: 5, date: "2026-10-06" } },
      ],
      today,
    );
    expect(withdrawal).toEqual({
      id: withdrawal!.id,
      date: "2026-10-05",
      time: null,
      amount: 20,
      kind: "withdrawal",
      description: "Pinautomaat",
      note: null,
    });
    expect((await repository.listBookedLines()).find((l) => l.key === "atm")?.cashMovementId).toBe(withdrawal!.id);
    const markt = await repository.createSpending({ description: "Markt", amount: 7.5, date: "2026-10-07", cash: true }, today);
    await repository.createSpending({ description: "Terug", amount: -1, date: "2026-10-08", cash: true }, today);
    expect(markt.cash).toBe(true);
    expect(card).toMatchObject({ cash: false });
    expect((await repository.listSpendings({ cash: true })).map((s) => s.description)).toEqual(["Terug", "Markt"]);
    // Cash spendings count in the spending stats as usual.
    expect(counted(await repository.listSpendings(), await repository.listCategories()).map((s) => s.description)).toContain("Markt");

    const current = await repository.reconcile("current", null, parseDay("2026-10-01"), today, today);
    expect(current.since.map((c) => [c.kind, c.amount])).toEqual([
      ["toCash", -2000],
      ["spending", -500],
    ]);
    expect(current.expected).toBe(10000 - 2000 - 500);

    expect(await repository.cashSummary(today)).toMatchObject({ any: true, balance: 20 - 7.5 + 1 });
    await repository.createCashMovement({ kind: "set", amount: 10, description: "Geteld", date: "2026-10-09" }, today);
    expect((await repository.cashSummary(today)).balance).toBe(10);
    // A set doesn't touch the current account.
    expect((await repository.reconcile("current", null, parseDay("2026-10-01"), today, today)).expected).toBe(7500);
    expect((await repository.listCashMovements({ kind: "set" })).map((m) => m.description)).toEqual(["Geteld"]);
  });

  test("cash lines money in become a deposit, counts as fromCash; mixed signs are rejected", async () => {
    await repository.createBalance({ account: "current", amount: 100, date: "2026-10-01" }, today);
    await expect(repository.book([{ lines: [line("a", "2026-10-05", -20), line("b", "2026-10-05", 30)], cash: { description: "x" } }], today)).rejects.toThrow("[0].cash: the lines must be all money out (a cash withdrawal) or all money in (a cash deposit)");
    const [withdrawal, deposit] = await repository.book(
      [
        { lines: [line("atm", "2026-10-05", -20)], cash: { description: "Pinautomaat" } },
        { lines: [line("in1", "2026-10-06", 15), line("in2", "2026-10-06", 5)], cash: { description: "Contant terug" } },
      ],
      today,
    );
    expect(deposit).toEqual({
      id: deposit!.id,
      date: "2026-10-06",
      time: null,
      amount: 20,
      kind: "deposit",
      description: "Contant terug",
      note: null,
    });
    expect((await repository.listBookedLines()).filter((l) => l.cashMovementId === deposit!.id).map((l) => l.key)).toEqual(["in1", "in2"]);
    expect(withdrawal).toMatchObject({ kind: "withdrawal", amount: 20 });

    const current = await repository.reconcile("current", null, parseDay("2026-10-01"), today, today);
    expect(current.since.map((c) => [c.kind, c.amount])).toEqual([
      ["toCash", -2000],
      ["fromCash", 2000],
    ]);
    expect(current.expected).toBe(10000);
    expect((await repository.cashSummary(today)).balance).toBe(0);
    expect((await repository.listCashMovements({ kind: "deposit" })).map((m) => m.id)).toEqual([deposit!.id]);

    const rebooked = await repository.rebook({ keys: ["in1", "in2"], booking: { cash: { description: "Terug" } } }, today);
    expect(rebooked).toMatchObject({ kind: "deposit", amount: 20, description: "Terug" });
    const manual = await repository.createCashMovement({ kind: "deposit", amount: 5, description: "Handmatig", date: "2026-10-07" }, today);
    expect(manual.kind).toBe("deposit");
    expect((await repository.cashSummary(today)).balance).toBe(-5);
  });

  test("cash booking can't mix signs; rebook and delete free the line; validation", async () => {
    await expect(repository.book([{ lines: [line("zero", "2026-10-05", 0)], cash: { description: "x" } }], today)).rejects.toThrow(
            "[0].cash: the lines must be all money out",
          );
    const [withdrawal] = await repository.book([{ lines: [line("atm", "2026-10-05", -20)], cash: { description: "Pinautomaat" } }], today);
    await expect(repository.deleteBookedLine("atm")).rejects.toThrow("cash movement");

    const rebooked = await repository.rebook({ keys: ["atm"], booking: { cash: { description: "Pinnen" } } }, today);
    expect(rebooked).toMatchObject({ amount: 20, description: "Pinnen", kind: "withdrawal" });
    expect((await repository.listCashMovements()).map((m) => m.id)).toEqual([rebooked!.id]);
    expect(rebooked!.id).not.toBe(withdrawal!.id);

    const spent = await repository.rebook({ keys: ["atm"], booking: { spending: { description: "Toch kaart", amount: 20 } } }, today);
    expect(spent).toMatchObject({ description: "Toch kaart" });
    expect(await repository.listCashMovements()).toEqual([]);

    await repository.deleteSpending(spent!.id);
    const [again] = await repository.book([{ lines: [line("atm", "2026-10-05", -20)], cash: { description: "Pinautomaat" } }], today);
    await repository.deleteCashMovement(again!.id);
    expect(await repository.listBookedLines()).toEqual([]);
    await expect(repository.deleteCashMovement(again!.id)).rejects.toThrow("not found");
    await expect(repository.createCashMovement({ kind: "set", amount: 5, description: "x", date: "2026-11-01" }, today)).rejects.toThrow(
            "future",
          );
    expect(await repository.cashSummary(today)).toEqual({ any: false, balance: 0, entries: [] });
  });

  test("cash pot spendings come off the pot but aren't to withdraw from the buffer", async () => {
    await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const kleding = await repository.createPot({ name: "Kleding", amountPerTerm: 20, from: "2026-09-01" }, today);
    await repository.createSpending({ description: "Jas", amount: 50, date: "2026-10-05", potId: kleding.id }, today);
    await repository.createSpending({ description: "Sokken", amount: 10, date: "2026-10-06", potId: kleding.id, cash: true }, today);
    const summary = await repository.potsSummary(today);
    expect(summary.pots[0].spent).toBe(60);
    // The pot had 40: Over paid the last 10 of the coat and the socks.
    expect(summary.buffer.toWithdraw).toBe(40);
    await repository.createBalance({ account: "current", amount: 1000, date: "2026-10-25" }, today);
    expect((await repository.overview(today)).current?.toWithdraw).toBe(4000);
  });
});

describe("amount timelines", () => {
  test("changing an amount from a date keeps every earlier occurrence, checkpoint expectation and contribution", async () => {
    const salaris = await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const huur = await repository.createExpense({ name: "Huur", amount: 150, cycle: monthly(28), account: "current" });
    const kleding = await repository.createPot({ name: "Kleding", amountPerTerm: 20, from: "2026-08-01" }, today);
    await repository.putSettings({ transfers: [{ name: "Vast", cycle: monthly(26), amount: 50 }] });
    await repository.createBalance({ account: "current", amount: 100, date: "2026-08-01" }, today);
    const expected = async () => (await repository.reconcile("current", null, parseDay("2026-08-01"), today, today)).expected;
    const contributed = async () => (await repository.potsSummary(today)).pots[0].perTerm.map((term) => term.contributed);
    const before = { expected: await expected(), contributed: await contributed() };

    await repository.updateIncome(salaris.id, { amount: 550, amountFrom: "2026-11-01" }, today);
    await repository.updateExpense(huur.id, { amount: 175 }, today);
    await repository.updatePot(kleding.id, { amountPerTerm: 30, amountFrom: "2026-11-01" }, today);
    await repository.putSettings({
      transfers: [{ name: "Vast", cycle: monthly(26), amount: [{ from: null, amount: 50 }, { from: "2026-11-01", amount: 60 }] }],
    });

    expect(await expected()).toBe(before.expected);
    expect(await contributed()).toEqual(before.contributed);
    expect((await repository.getIncome(salaris.id)).amounts).toEqual([
      { from: null, amount: 500 },
      { from: "2026-11-01", amount: 550 },
    ]);
    // Without amountFrom the change starts today.
    expect((await repository.getExpense(huur.id)).amounts).toEqual([
      { from: null, amount: 150 },
      { from: "2026-10-25", amount: 175 },
    ]);
    expect((await repository.potsSummary(parseDay("2026-11-25"))).pots[0]).toMatchObject({ amountPerTerm: 30 });
    const later = await repository.overview(parseDay("2026-11-30"));
    expect(later.nextIncomes[0]).toMatchObject({ amount: 55000 });
    expect(later.transfers[0]).toMatchObject({ amount: 6000 });

    // `amounts` replaces the whole timeline; a fixed transfer that never changes is stored as plain euros.
    expect((await repository.updateIncome(salaris.id, { amounts: [{ from: null, amount: 600 }] }, today)).amounts).toEqual([
      { from: null, amount: 600 },
    ]);
    await repository.putSettings({
      transfers: [{ name: "Vast", cycle: monthly(26), amount: [{ from: null, amount: 50 }, { from: "2026-11-01", amount: 50 }] }],
    });
    expect((await repository.getSettings()).transfers[0].amount).toBe(50);
  });

  test("config round trip keeps timelines; plain amounts still work", async () => {
    await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const telefoon = await repository.createExpense({ name: "Telefoon", amount: 20, cycle: monthly(5), account: "fixed" });
    await repository.updateExpense(telefoon.id, { amount: 25, amountFrom: "2027-01-01" }, today);
    const config = await repository.getConfig();
    await repository.replaceConfig(configSchema.parse(config), today);
    expect(await repository.getConfig()).toEqual(config);
    expect(() =>
      configSchema.parse({ ...config, incomes: [{ name: "X", amount: 1, amounts: [{ from: null, amount: 1 }], cycle: monthly(1) }] }),
    ).toThrow("either");
  });
});

describe("pot kinds", () => {
  const line = (key: string, date: string, amount: number) => ({ key, date, amount });
  const bufferSettings = {
    transfers: [
      { name: "Vaste lasten", cycle: monthly(25), amount: "auto" as const },
      { name: "Naar buffer", cycle: monthly(26), amount: "auto" as const, account: "buffer" as const },
    ],
  };

  test("kind defaults to saving; it can change until spendings or top-ups are linked", async () => {
    const kleding = await repository.createPot({ name: "Kleding", amountPerTerm: 20 }, today);
    expect(kleding.kind).toBe("saving");
    const boodschappen = await repository.createPot({ name: "Boodschappen", kind: "running", amountPerTerm: 200 }, today);
    expect(boodschappen.kind).toBe("running");

    expect((await repository.updatePot(kleding.id, { kind: "running" }, today)).kind).toBe("running");
    expect((await repository.updatePot(kleding.id, { kind: "saving" }, today)).kind).toBe("saving");

    await repository.createSpending({ description: "Melk", amount: 2, potId: boodschappen.id }, today);
    await expect(repository.updatePot(boodschappen.id, { kind: "saving" }, today)).rejects.toThrow(HttpError);
    await expect(repository.updatePot(boodschappen.id, { kind: "saving" }, today)).rejects.toThrow("kind can't change");
    expect((await repository.updatePot(boodschappen.id, { kind: "running", name: "Eten" }, today)).name).toBe("Eten");

    await repository.createPotTopUp({ potId: kleding.id, amount: 10, description: "Extra" }, today);
    await expect(repository.updatePot(kleding.id, { kind: "running" }, today)).rejects.toThrow("1 top-ups");
  });

  test("planned vs actual: counting date, weeks with rollover and a selected termijn", async () => {
    await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const uitgaan = await repository.createPot(
      { name: "Uitgaan", kind: "running", amountPerTerm: 310, from: "2026-09-01" },
      today,
    );
    const feest = await repository.createOuting({ name: "Feest", date: "2026-10-30" });
    const later = await repository.createOuting({ name: "Festival", date: "2026-12-05" });
    // Ticket paid in the previous termijn for an outing in this one, and one for a later termijn.
    await repository.createSpending(
      { description: "Ticket", amount: 40, date: "2026-10-20", potId: uitgaan.id, outingId: feest.id },
      today,
    );
    await repository.createSpending(
      { description: "Ticket", amount: 35, date: "2026-10-22", potId: uitgaan.id, outingId: later.id },
      today,
    );

    const pot = (await repository.potsSummary(today)).pots[0];
    expect(pot).toMatchObject({ spent: 75, prepaid: 35, balance: 270 });
    expect(pot.perTerm.find((t) => t.start === "2026-09-25")).toMatchObject({ spent: 0 });
    expect(pot.current).toMatchObject({ contributed: 310, spent: 40, difference: 270 });
    expect(pot.current.weeks.slice(0, 2)).toEqual([
      { start: "2026-10-25", end: "2026-10-25", budget: 10, spent: 0, difference: 10, available: 10 },
      { start: "2026-10-26", end: "2026-11-01", budget: 70, spent: 40, difference: 30, available: 40 },
    ]);
    expect(pot.selected).toEqual(pot.current);

    const next = (await repository.potsSummary(today, parseDay("2026-12-01"))).pots[0].selected;
    expect(next).toMatchObject({ start: "2026-11-25", end: "2026-12-24", contributed: 310, spent: 35, balance: 275 });
  });

  test("a saving pot counts a ticket when paid, in its termijnen and trend; the total keeps the outing's day", async () => {
    await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const feesten = await repository.createPot({ name: "Feesten", amountPerTerm: 50, from: "2026-09-25" }, today);
    const later = await repository.createOuting({ name: "Festival", date: "2026-12-05" });
    await repository.createSpending(
      { description: "Ticket", amount: 35, date: "2026-10-25", potId: feesten.id, outingId: later.id },
      today,
    );
    const pot = (await repository.potsSummary(today)).pots[0];
    expect(pot).toMatchObject({ prepaid: 0, balance: 65, current: { spent: 35, balance: 65 } });
    const trends = await repository.trends(today);
    expect(trends.pots[0].trend.term.soFar).toBe(35);
    expect(trends.total.term.soFar).toBe(0);
  });

  test("running pots: no buffer transfer, nothing to withdraw, balance resets every termijn", async () => {
    await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    await repository.putSettings(bufferSettings);
    const kleding = await repository.createPot({ name: "Kleding", amountPerTerm: 20, from: "2026-09-01" }, today);
    const boodschappen = await repository.createPot(
      { name: "Boodschappen", kind: "running", amountPerTerm: 200, from: "2026-09-01" },
      today,
    );
    // Only the saving pot is moved to the buffer.
    expect((await repository.transfers(today)).find((t) => t.name === "Naar buffer")?.amount).toBe(2000);

    await repository.createSpending({ description: "Jas", amount: 50, date: "2026-10-05", potId: kleding.id }, today);
    await repository.createSpending({ description: "Supermarkt", amount: 150, date: "2026-10-20", potId: boodschappen.id }, today);
    await repository.createSpending({ description: "Markt", amount: 30, date: "2026-10-25", potId: boodschappen.id }, today);

    const summary = await repository.potsSummary(today);
    const running = summary.pots.find((p) => p.id === boodschappen.id)!;
    expect(running).toMatchObject({ kind: "running", contributed: 600, spent: 180, toppedUp: 0, balance: 170 });
    expect(running.current).toMatchObject({ start: "2026-10-25", end: "2026-11-24", contributed: 200, toppedUp: 0, spent: 30 });
    expect(summary.buffer).toMatchObject({ pots: 20, toWithdraw: 40, perTerm: 20 });

    await repository.createBalance({ account: "current", amount: 1000, date: "2026-10-25" }, today);
    const overview = await repository.overview(today);
    expect(overview.current?.toWithdraw).toBe(4000);
    expect(overview.current?.deductions.map((m) => [m.name, m.amount])).toEqual([["Naar buffer", 2000]]);
  });

  test("top-ups: crud, saving pots only, booked and rebooked, reconciled on both accounts, in the pot balance", async () => {
    await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    await repository.putSettings(bufferSettings);
    const kleding = await repository.createPot({ name: "Kleding", amountPerTerm: 20, from: "2026-10-01" }, today);
    const boodschappen = await repository.createPot({ name: "Boodschappen", kind: "running", amountPerTerm: 200 }, today);

    const hand = await repository.createPotTopUp(
      { potId: kleding.id, amount: 15, date: "2026-10-03", description: "Verjaardagsgeld" },
      today,
    );
    expect(hand).toEqual({
      id: hand.id,
      potId: kleding.id,
      date: "2026-10-03",
      time: null,
      amount: 15,
      description: "Verjaardagsgeld",
      note: null,
    });
    await expect(repository.createPotTopUp({ potId: boodschappen.id, amount: 5, description: "x" }, today)).rejects.toThrow(
            "running pot",
          );
    await expect(repository.createPotTopUp({ potId: 999, amount: 5, description: "x" }, today)).rejects.toThrow("pot 999");
    await expect(repository.createPotTopUp({ potId: kleding.id, amount: 5, description: "x", date: "2026-11-01" }, today)).rejects.toThrow("future");
    expect(await repository.updatePotTopUp(hand.id, { amount: 25, time: "10:00" }, today)).toMatchObject({ amount: 25, time: "10:00" });
    await expect(repository.updatePotTopUp(hand.id, { potId: boodschappen.id }, today)).rejects.toThrow("running pot");

    const [booked] = await repository.book(
      [{ lines: [line("t1", "2026-10-10", -40)], potTopUp: { potId: kleding.id, description: "Bijstorten" } }],
      today,
    );
    expect(booked).toMatchObject({ potId: kleding.id, amount: 40, date: "2026-10-10" });
    expect((await repository.listBookedLines())[0].potTopUpId).toBe(booked!.id);
    await expect(repository.book([{ lines: [line("t2", "2026-10-11", 5)], potTopUp: { potId: kleding.id, description: "x" } }], today)).rejects.toThrow("[0].potTopUp.amount");
    await expect(repository.book(
              [{ lines: [line("t3", "2026-10-11", -5)], potTopUp: { potId: boodschappen.id, description: "x" } }],
              today,
            )).rejects.toThrow("[0].potTopUp.potId");
    await expect(repository.deleteBookedLine("t1")).rejects.toThrow("pot top-up");
    expect((await repository.listPotTopUps({ potId: kleding.id })).map((t) => t.amount)).toEqual([40, 25]);
    expect((await repository.listPotTopUps({ from: "2026-10-05" })).map((t) => t.amount)).toEqual([40]);

    await repository.createBalance({ account: "buffer", amount: 0, date: "2026-10-01" }, today);
    await repository.createBalance({ account: "current", amount: 0, date: "2026-10-01" }, today);
    const buffer = await repository.reconcile("buffer", null, parseDay("2026-10-01"), today, today);
    expect(buffer.since.filter((c) => c.kind === "potTopUp").map((c) => [c.name, c.amount])).toEqual([
      ["Kleding: Verjaardagsgeld", 2500],
      ["Kleding: Bijstorten", 4000],
    ]);
    const current = await repository.reconcile("current", null, parseDay("2026-10-01"), today, today);
    expect(current.since.filter((c) => c.kind === "toPot").map((c) => c.amount)).toEqual([-2500, -4000]);

    const pot = (await repository.potsSummary(today)).pots.find((p) => p.id === kleding.id)!;
    expect(pot).toMatchObject({ contributed: 40, toppedUp: 65, balance: 105 });
    expect(pot.perTerm.map((t) => t.toppedUp)).toEqual([65, 0]);
    expect((await repository.potsSummary(today)).buffer.pots).toBe(105);

    const rebooked = await repository.rebook(
      { keys: ["t1"], booking: { potTopUp: { potId: kleding.id, description: "Opnieuw" } } },
      today,
    );
    expect((await repository.listPotTopUps()).map((t) => t.id)).toEqual([rebooked!.id, hand.id]);
    await expect(repository.deletePot(kleding.id)).rejects.toThrow("has top-ups");
    const config = await repository.getConfig();
    await expect(repository.replaceConfig({ ...config, pots: [] }, today)).rejects.toThrow("has top-ups");

    await repository.deletePotTopUp(rebooked!.id);
    expect(await repository.listBookedLines()).toEqual([]);
    await expect(repository.deletePotTopUp(rebooked!.id)).rejects.toThrow("not found");
    await repository.deletePotTopUp(hand.id);
    await repository.deletePot(kleding.id);
  });

  test("config: kind kept when omitted for an existing pot, saving for a new one; a change with spendings is a 409", async () => {
    const boodschappen = await repository.createPot({ name: "Boodschappen", kind: "running", amountPerTerm: 200 }, today);
    await repository.createSpending({ description: "Melk", amount: 2, potId: boodschappen.id }, today);
    const config = await repository.getConfig();
    await repository.replaceConfig(
      { ...config, pots: [{ id: boodschappen.id, name: "Boodschappen", amountPerTerm: 200 }, { name: "Fiets", amountPerTerm: 10 }] },
      today,
    );
    expect((await repository.listPots()).map((p) => [p.name, p.kind])).toEqual([
      ["Boodschappen", "running"],
      ["Fiets", "saving"],
    ]);
    await expect(repository.replaceConfig(
              { ...config, pots: [{ id: boodschappen.id, name: "Boodschappen", kind: "saving", amountPerTerm: 200 }] },
              today,
            )).rejects.toThrow("pots[0].kind");
  });

  test("potsFrom: kept when omitted on PUT; withoutPot lists pot-less spendings paid from it", async () => {
    await repository.putSettings({ ...bufferSettings, potsFrom: "2026-10-01" });
    expect((await repository.getSettings()).potsFrom).toBe("2026-10-01");
    await repository.putSettings(bufferSettings);
    expect((await repository.getSettings()).potsFrom).toBe("2026-10-01");
    expect((await repository.getConfig()).settings.potsFrom).toBe("2026-10-01");

    const kleding = await repository.createPot({ name: "Kleding", amountPerTerm: 20 }, today);
    await repository.createSpending({ description: "Oud", amount: 1, date: "2026-09-30" }, today);
    await repository.createSpending({ description: "Snack", amount: 2, date: "2026-10-01" }, today);
    await repository.createSpending({ description: "Jas", amount: 50, date: "2026-10-02", potId: kleding.id }, today);
    expect((await repository.listSpendings({ withoutPot: true })).map((s) => s.description)).toEqual(["Snack"]);
    expect(await repository.listSpendings({ withoutPot: false })).toHaveLength(3);

    await repository.putSettings({ ...bufferSettings, potsFrom: null });
    expect(await repository.listSpendings({ withoutPot: true })).toEqual([]);
  });
});

describe("listBookedLines per item", () => {
  test("filters by spending, income, expense (payment and refund) and transfer name", async () => {
    const salary = await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const phone = await repository.createExpense({ name: "Telefoon", amount: 20, cycle: monthly(10), account: "current" });
    await repository.putSettings({ transfers: [{ name: "Naar vaste lasten", cycle: monthly(26), amount: 20 }] });
    const line = (key: string, date: string, amount: number) => ({ lines: [{ key, date, amount }] });
    const [spending] = await repository.book(
      [
        { ...line("s", "2026-10-11", -6), spending: { description: "Koffie", amount: 6 } },
        { ...line("i", "2026-10-25", 500), plan: { kind: "income", incomeId: salary.id, date: "2026-10-25" } },
        { ...line("e", "2026-10-10", -20), plan: { kind: "expense", expenseId: phone.id, date: "2026-10-10" } },
        { ...line("r", "2026-10-09", 20), plan: { kind: "refund", expenseId: phone.id, date: "2026-10-09" } },
        { ...line("t", "2026-09-26", -20), plan: { kind: "transfer", transfer: "Naar vaste lasten", date: "2026-09-26" } },
      ],
      today,
    );
    const keys = async (filter: Parameters<Repository["listBookedLines"]>[0]) =>
      (await repository.listBookedLines(filter)).map((l) => l.key);
    expect(await keys({ spendingId: spending!.id })).toEqual(["s"]);
    expect(await keys({ incomeId: salary.id })).toEqual(["i"]);
    expect(await keys({ expenseId: phone.id })).toEqual(["r", "e"]);
    expect(await keys({ transfer: "Naar vaste lasten" })).toEqual(["t"]);
    expect(await keys({ incomeId: salary.id + 100 })).toEqual([]);
  });
});

describe("trends and bulk assign", () => {
  const setup = async () => {
    await repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const boodschappen = await repository.createPot({ name: "Boodschappen", kind: "running", amountPerTerm: 100, from: "2026-10-25" }, today);
    const vakantie = await repository.createPot({ name: "Vakantie", kind: "saving", amountPerTerm: 50, from: "2026-10-25" }, today);
    const eten = await repository.createCategory({ name: "Testeten" });
    return { boodschappen, vakantie, eten };
  };

  test("bulk assign previews, then assigns only pot-less matches; old ones are history, not money", async () => {
    const { boodschappen, vakantie, eten } = await setup();
    const old = [
      await repository.createSpending({ description: "Supermarkt", amount: 40, date: "2026-08-30", categoryId: eten.id }, today),
      await repository.createSpending({ description: "Supermarkt", amount: 60, date: "2026-09-30", categoryId: eten.id }, today),
    ];
    await repository.createSpending({ description: "Hotel", amount: 300, date: "2026-09-10", potId: vakantie.id, categoryId: eten.id }, today);
    await repository.createSpending({ description: "Bioscoop", amount: 12, date: "2026-09-12" }, today);

    const preview = await repository.assignPot({ potId: boodschappen.id, categoryId: eten.id, apply: false });
    expect(preview).toMatchObject({ applied: false, count: 2, total: 100 });
    expect(preview.spendings.map((s) => s.id)).toEqual([old[1].id, old[0].id]);
    expect(await repository.listSpendings({ potId: boodschappen.id })).toEqual([]);

    expect(await repository.assignPot({ potId: boodschappen.id, categoryId: eten.id, from: "2026-09-01", apply: true })).toMatchObject({
      applied: true,
      count: 1,
    });
    expect((await repository.listSpendings({ potId: boodschappen.id })).map((s) => s.id)).toEqual([old[1].id]);
    expect((await repository.getSpending(old[0].id)).potId).toBeNull();

    // The hotel was paid before Vakantie's start: history, so its balance and the buffer stay untouched.
    const summary = await repository.potsSummary(today);
    expect(summary.pots.find((p) => p.id === vakantie.id)).toMatchObject({ spent: 0, balance: 50 });
    expect(summary.buffer.toWithdraw).toBe(0);
    expect(summary.pots.find((p) => p.id === boodschappen.id)?.balance).toBe(100);

    await expect(repository.assignPot({ potId: 999, from: "2026-01-01", apply: false })).rejects.toThrow("does not exist");
    await expect(repository.assignPot({ potId: boodschappen.id, outingId: 999, apply: false })).rejects.toThrow("does not exist");
  });

  test("trends: per pot with history and an estimate from the next termijn, total and daily", async () => {
    const { boodschappen, vakantie } = await setup();
    await repository.createSpending({ description: "Supermarkt", amount: 40, date: "2026-08-25", potId: boodschappen.id }, today);
    await repository.createSpending({ description: "Supermarkt", amount: 60.5, date: "2026-09-25", potId: boodschappen.id }, today);
    await repository.createSpending({ description: "Supermarkt", amount: 30, date: "2026-10-25", potId: boodschappen.id }, today);
    await repository.createSpending({ description: "Hotel", amount: 300, date: "2026-10-25", potId: vakantie.id }, today);
    await repository.createSpending({ description: "Later", amount: 99, date: "2026-11-01" }, today);

    const trends = await repository.trends(today);
    const pot = trends.pots.find((p) => p.id === boodschappen.id)!;
    expect(pot.trend.term).toMatchObject({ start: "2026-10-25", through: "2026-10-25", soFar: 30, average: 50.25, difference: -20.25 });
    expect(pot.trend.term.earlier.map((t) => t.spent)).toEqual([40, 60.5]);
    expect(pot.estimate).toMatchObject({ average: 50.25, suggested: 51, from: "2026-11-25" });
    expect(pot.estimate!.basis).toEqual([
      { start: "2026-08-25", end: "2026-09-24", spent: 40 },
      { start: "2026-09-25", end: "2026-10-24", spent: 60.5 },
    ]);
    expect(pot.amountPerTerm).toBe(100);
    expect(trends.pots.find((p) => p.id === vakantie.id)!.estimate).toBeNull();
    expect(trends.total.term.soFar).toBe(330);
    expect(trends.daily.term.soFar).toBe(30);

    expect((await repository.trends(today, { date: "2026-10-01", terms: 1 })).total.term).toMatchObject({
      start: "2026-09-25",
      soFar: 60.5,
      average: 40,
    });
  });

  test("leftover: free to spend minus what running pots still hold; spendings after the checkpoint stay held", async () => {
    const { boodschappen } = await setup();
    await repository.createBalance({ account: "current", amount: 300, date: "2026-10-25", time: "12:00" }, today);
    await repository.createSpending({ description: "Supermarkt", amount: 30, date: "2026-10-25", time: "10:00", potId: boodschappen.id }, today);
    await repository.createSpending({ description: "Supermarkt", amount: 20, date: "2026-10-25", time: "15:00", potId: boodschappen.id }, today);

    const current = (await repository.overview(today)).current!;
    expect(current.reserves).toEqual([{ potId: boodschappen.id, amount: 7000 }]);
    expect(current.leftover).toBe(current.free - 7000);
  });

  describe("debts", () => {
    const owe = async (potId: number | null, amount = 13) => await repository.createDebt({ description: "2 bier", amount, date: "2026-10-25", creditor: "Sam", potId }, today);
    const state = async (day = today) => {
      const { current } = await repository.overview(day);
      return { free: current!.free, leftover: current!.leftover, owed: current!.owed.map((d) => d.debtId) };
    };

    test("open: off free to spend and its running pot, not off Over or the spending totals", async () => {
      const { boodschappen } = await setup();
      await repository.createBalance({ account: "current", amount: 300, date: "2026-10-25", time: "12:00" }, today);
      const before = await state();
      const total = (await repository.trends(today)).total.term.soFar;
      const debt = await owe(boodschappen.id);
      expect(debt).toMatchObject({ amount: 13, creditor: "Sam", spendingId: null });
      expect(await state()).toEqual({ free: before.free - 1300, leftover: before.leftover, owed: [debt.id] });
      expect((await repository.potsSummary(today)).pots.find((p) => p.id === boodschappen.id)!.current).toMatchObject({ spent: 13, balance: 87 });
      expect((await repository.trends(today)).total.term.soFar).toBe(total);
      expect(await repository.listSpendings()).toEqual([]);
    });

    test("without a pot it comes off Over", async () => {
      await setup();
      await repository.createBalance({ account: "current", amount: 300, date: "2026-10-25" }, today);
      const before = await state();
      await owe(null);
      expect(await state()).toMatchObject({ free: before.free - 1300, leftover: before.leftover - 1300 });
    });

    test("saving pot: off the pot, not off free to spend or the buffer account", async () => {
      const { vakantie } = await setup();
      await repository.createBalance({ account: "current", amount: 300, date: "2026-10-25" }, today);
      const before = await state();
      const summary = await repository.potsSummary(today);
      await owe(vakantie.id);
      expect(await state()).toEqual(before);
      const after = await repository.potsSummary(today);
      const balance = (s: typeof summary) => s.pots.find((p) => p.id === vakantie.id)!.balance;
      expect(balance(after)).toBeCloseTo(balance(summary) - 13);
      expect(after.buffer).toEqual(summary.buffer);
    });

    test("paid by a booked line: free to spend stays the same until and after the balance has the payment", async () => {
      const { boodschappen } = await setup();
      await repository.createBalance({ account: "current", amount: 300, date: "2026-10-25", time: "12:00" }, today);
      const a = await owe(boodschappen.id, 4.5);
      const b = await owe(boodschappen.id, 8.5);
      const open = await state();
      const lines = [{ key: "tikkie", date: "2026-10-25", amount: -13 }];
      const spending = { description: "Tikkie", amount: 13, date: "2026-10-25", time: "15:00", potId: boodschappen.id };
      const [paid] = await repository.book([{ lines, spending: { ...spending, debtIds: [a.id, b.id] } }], today);
      expect(await repository.listDebts({ spendingId: paid!.id })).toHaveLength(2);
      expect(await repository.listDebts({ open: true })).toEqual([]);
      expect((await repository.potsSummary(today)).pots.find((p) => p.id === boodschappen.id)!.current.spent).toBe(13);
      expect(await state()).toEqual(open);

      await repository.createBalance({ account: "current", amount: 287, date: "2026-10-25", time: "18:00" }, today);
      expect(await state()).toEqual({ ...open, owed: [] });

      await expect(repository.createSpending({ ...spending, debtIds: [a.id] }, today)).rejects.toThrow("already settled");
      expect(await repository.listSpendings()).toHaveLength(1);

      await repository.rebook({ keys: ["tikkie"], booking: { spending } }, today);
      expect(await repository.listDebts({ open: true })).toHaveLength(2);
    });

    test("paid with cash: gone right away; deleting the spending opens it again", async () => {
      await setup();
      await repository.createBalance({ account: "current", amount: 300, date: "2026-10-25", time: "12:00" }, today);
      const before = await state();
      const debt = await owe(null);
      const paid = await repository.createSpending({ description: "Contant", amount: 13, time: "15:00", cash: true, debtIds: [debt.id] }, today);
      expect(await state()).toEqual(before);
      await repository.deleteSpending(paid.id);
      expect((await repository.getDebt(debt.id)).spendingId).toBeNull();
    });

    test("references and dates are checked, deleted items unlinked", async () => {
      const { boodschappen } = await setup();
      await expect(repository.createDebt({ description: "x", amount: 1, date: "2026-10-26" }, today)).rejects.toThrow("future");
      await expect(repository.createDebt({ description: "x", amount: 1, potId: 99 }, today)).rejects.toThrow("pot 99");
      const debt = await owe(boodschappen.id);
      await expect(repository.updateDebt(debt.id, { spendingId: 99 }, today)).rejects.toThrow("spending 99");
      await expect(repository.createSpending({ description: "x", amount: 1, debtIds: [99] }, today)).rejects.toThrow("debt 99");
      expect(await repository.listSpendings()).toEqual([]);
      await repository.deletePot(boodschappen.id);
      expect((await repository.getDebt(debt.id)).potId).toBeNull();
      expect((await repository.updateDebt(debt.id, { amount: 5.5 }, today)).amount).toBe(5.5);
      await repository.deleteDebt(debt.id);
      expect(await repository.listDebts()).toEqual([]);
    });
  });

  test("a pot raised after the buffer transfer: to transfer, not left over, until booked", async () => {
    const { vakantie } = await setup();
    const day = parseDay("2026-10-27");
    const transfer = (key: string, date: string, amount: number) => ({
      lines: [{ key, date, amount }],
      plan: { kind: "transfer" as const, transfer: "Buffer", date: "2026-10-26" },
    });
    await repository.putSettings({ transfers: [{ name: "Buffer", cycle: monthly(26), amount: "auto", account: "buffer" }] });
    await repository.createBalance({ account: "buffer", amount: 0, date: "2026-10-24" }, day);
    // The transfer is still planned: nothing missing.
    expect((await repository.potsSummary(today)).buffer.toTransfer).toBe(0);

    await repository.book([transfer("a", "2026-10-26", -50)], day);
    await repository.createBalance({ account: "current", amount: 400, date: "2026-10-27", time: "06:00" }, day);
    expect((await repository.potsSummary(day)).buffer.toTransfer).toBe(0);

    await repository.updatePot(vakantie.id, { amounts: [{ from: null, amount: 80 }] }, day);
    const before = (await repository.overview(day)).current!;
    expect((await repository.potsSummary(day)).buffer.toTransfer).toBe(30);
    expect(before.toBuffer).toBe(3000);
    expect(before.leftover).toBe(before.free - 10000 - 3000);

    // Moved after the checkpoint: done, but that money is still in the current balance.
    await repository.book([transfer("b", "2026-10-28", -30)], day + 1);
    expect((await repository.potsSummary(day + 1)).buffer.toTransfer).toBe(0);
    expect((await repository.overview(day + 1)).current!.leftover).toBe(before.leftover);
  });

  test("an income transfer: what the booked lines show as not moved yet", async () => {
    await setup();
    const toeslag = await repository.createIncome({ name: "Toeslag", amount: 100, cycle: monthly(20) });
    await repository.putSettings({ transfers: [{ name: "Na toeslag", cycle: monthly(21), amount: { income: toeslag.id } }] });
    const move = (key: string, date: string, amount: number) => ({
      lines: [{ key, date, amount }],
      plan: { kind: "transfer" as const, transfer: "Na toeslag", date: "2026-10-21" },
    });
    // The real payment counts, not the planned 100.
    await repository.book([{ lines: [{ key: "in", date: "2026-10-20", amount: 110 }], plan: { kind: "income", incomeId: toeslag.id, date: "2026-10-20" } }], today);
    expect(await repository.incomeTransferShortages(today)).toEqual([]);
    await repository.book([move("a", "2026-10-21", -90)], today);
    expect(await repository.incomeTransferShortages(today)).toEqual([]);
    await insertSkipped("later", "2026-10-22", -100);
    expect(await repository.incomeTransferShortages(today)).toMatchObject([{ name: "Na toeslag", received: 11000, moved: 9000, missing: 2000 }]);
    await repository.createBalance({ account: "current", amount: 400, date: "2026-10-25" }, today);
    expect((await repository.overview(today)).current!.toFixed).toBe(2000);
    await repository.book([move("b", "2026-10-23", -20)], today);
    expect(await repository.incomeTransferShortages(today)).toEqual([]);
  });

  test("leftover to save: this termijn's own part stays, pot-less spendings and extra money count", async () => {
    await setup();
    await repository.createSpending({ description: "Kabel", amount: 4, date: "2026-10-25" }, today);
    await repository.createSpending({ description: "Contant", amount: 7, date: "2026-10-25", cash: true }, today);
    await repository.createSpending({ description: "Vorige termijn", amount: 9, date: "2026-10-24" }, today);
    await repository.createOneOffIncome({ description: "Fiets verkocht", amount: 20, date: "2026-10-25" }, today);
    expect(await repository.leftoverToSave(today, 5000, 1000)).toBe(0);
    await repository.createBalance({ account: "current", amount: 400, date: "2026-10-25" }, today);
    expect(await repository.leftoverToSave(today, 5000, 1000)).toBe(5000 - (1000 + 2000 - 400));
  });

  describe("leftover term", () => {
    const planned = 35000;
    const day = parseDay("2026-11-02");
    const state = async (at = day) => await repository.leftoverTerm(day, at, planned);
    /** Salary in on the 25th, 50 to the buffer: 450 for the running pot (100) and Over (350). */
    const start = async () => {
      const pots = await setup();
      await repository.putSettings({ transfers: [{ name: "Buffer", cycle: monthly(26), amount: "auto", account: "buffer" }], potsFrom: "2026-10-25" });
      await repository.createBalance({ account: "buffer", amount: 0, date: "2026-10-24" }, day);
      await repository.createBalance({ account: "current", amount: 0, date: "2026-10-24" }, day);
      await repository.book([{ lines: [{ key: "buffer", date: "2026-10-26", amount: -50 }], plan: { kind: "transfer", transfer: "Buffer", date: "2026-10-26" } }], day);
      return pots;
    };
    const balance = async (amount: number, time?: string) => await repository.createBalance({ account: "current", amount, date: "2026-11-01", time }, day);

    test("no surprises: the planned amount; spendings before and after the balance come off", async () => {
      await start();
      await repository.createSpending({ description: "Kabel", amount: 20, date: "2026-10-30" }, day);
      await balance(430);
      expect(await state()).toEqual({ spent: 2000, owed: 0, now: { planned: 35000, available: 35000, balance: 33000, difference: 0, covered: 33000, shortfall: 0, overspent: [] } });
      await repository.createSpending({ description: "Spel", amount: 30, date: "2026-11-02" }, day);
      expect(await state()).toMatchObject({ spent: 5000, now: { available: 35000, balance: 30000 } });
      const listed = await repository.listSpendings({ withoutPot: true });
      expect(listed.reduce((sum, s) => sum + s.amount, 0)).toBe(50);
    });

    test("what the account misses for the pots equals the overview's; Over keeps its planned amount", async () => {
      const { boodschappen } = await start();
      await repository.createPot({ name: "Vervoer", kind: "running", amountPerTerm: 40, from: "2026-10-25" }, day);
      await repository.createSpending({ description: "Supermarkt", amount: 130, date: "2026-10-30", potId: boodschappen.id }, day);
      await repository.createSpending({ description: "Kabel", amount: 310, date: "2026-10-30" }, day);
      await repository.createBalance({ account: "current", amount: 5, date: "2026-11-01" }, day);
      const { now } = await state();
      expect(now).toMatchObject({ planned: 35000, available: 32000, balance: 1000, difference: -4500, covered: 0, shortfall: 3500, overspent: [{ potId: boodschappen.id, amount: 3000 }] });
      expect((await repository.overview(day)).current!.leftover).toBe(-3500);
    });

    test("saving-pot purchases not back from the buffer don't touch it", async () => {
      const { vakantie } = await start();
      await repository.createSpending({ description: "Hotel", amount: 25, date: "2026-10-30", potId: vakantie.id }, day);
      await balance(425);
      await repository.createSpending({ description: "Trein", amount: 10, date: "2026-11-02", potId: vakantie.id }, day);
      expect((await state()).now).toMatchObject({ available: 35000, difference: 0 });
    });

    test("Over pays what an empty saving pot can't; only the pot's part comes back from the buffer", async () => {
      const { vakantie } = await start();
      await repository.createSpending({ description: "Hotel", amount: 45, date: "2026-10-30", potId: vakantie.id }, day);
      await repository.createSpending({ description: "Trein", amount: 20, date: "2026-10-31", potId: vakantie.id }, day);
      await balance(385);
      const expected = { available: 33500, balance: 33500, difference: 0, overspent: [{ potId: vakantie.id, amount: 1500 }] };
      expect((await state()).now).toMatchObject(expected);
      const buffer = async () => (await repository.potsSummary(day)).buffer;
      expect(await buffer()).toMatchObject({ pots: 0, toWithdraw: 50, toTransfer: 0 });
      expect(await repository.leftoverToSave(day, (await repository.overview(day)).current!.leftover, planned)).toBe(0);

      await repository.createSpending({ description: "Museum", amount: 10, date: "2026-11-02", potId: vakantie.id }, day);
      expect((await state()).now).toMatchObject({ available: 32500, difference: 0, overspent: [{ amount: 2500 }] });
      await repository.createBufferWithdrawal({ amount: 50, date: "2026-11-02", description: "Terug" }, day);
      expect(await buffer()).toMatchObject({ pots: 0, toWithdraw: 0, toTransfer: 0, expected: 0 });
      await repository.createBalance({ account: "current", amount: 425, date: "2026-11-02" }, day);
      expect((await state()).now).toMatchObject({ available: 32500, difference: 0 });
      expect((await repository.potsSummary(parseDay("2026-11-25"))).pots.find((p) => p.id === vakantie.id)).toMatchObject({ balance: 50, fromLeftover: 25 });
    });

    test("an open debt of a saving pot: Over owes what the pot can't pay, also once paid", async () => {
      const { vakantie } = await start();
      await balance(450);
      const debt = await repository.createDebt({ description: "Tikkie", amount: 70, date: "2026-10-30", potId: vakantie.id }, day);
      expect((await state()).now).toMatchObject({ available: 33000, difference: 0 });
      expect((await repository.potsSummary(day)).buffer).toMatchObject({ pots: 50, toWithdraw: 0, toTransfer: 0 });
      await repository.createSpending({ description: "Tikkie", amount: 70, date: "2026-11-02", potId: vakantie.id, debtIds: [debt.id] }, day);
      expect((await state()).now).toMatchObject({ available: 33000, difference: 0 });
      expect((await repository.potsSummary(day)).buffer).toMatchObject({ pots: 0, toWithdraw: 50, toTransfer: 0 });
    });

    test("pausing a pot doesn't turn its old purchases into Over's", async () => {
      const { vakantie } = await start();
      await repository.createSpending({ description: "Hotel", amount: 30, date: "2026-10-30", potId: vakantie.id }, day);
      await repository.updatePot(vakantie.id, { active: false }, day);
      await balance(420);
      expect((await state()).now).toMatchObject({ available: 35000, overspent: [] });
    });

    test("open debts count as used, also once paid after the balance", async () => {
      await start();
      await balance(450);
      const debt = await repository.createDebt({ description: "Tikkie", amount: 13, date: "2026-10-30" }, day);
      expect(await state()).toMatchObject({ spent: 0, owed: 1300, now: { available: 35000, balance: 33700 } });
      await repository.createSpending({ description: "Tikkie", amount: 13, date: "2026-11-02", debtIds: [debt.id] }, day);
      expect(await state()).toMatchObject({ spent: 1300, owed: 0, now: { available: 35000, balance: 33700, difference: 0 } });
    });

    test("cash, one-off income and savings count, before and after the balance", async () => {
      await start();
      const account = await repository.createSavingsAccount({ name: "Spaar" }, day);
      const moves = async (date: string) => {
        await repository.createCashMovement({ kind: "withdrawal", amount: 50, date, description: "Pinnen" }, day);
        await repository.createSpending({ description: "Markt", amount: 20, date, cash: true }, day);
        await repository.createOneOffIncome({ description: "Fiets", amount: 40, date }, day);
        await repository.createSavingsTransfer({ savingsAccountId: account.id, amount: 15, date, description: "Opname" }, day);
      };
      await moves("2026-10-30");
      await balance(455);
      expect(await state()).toEqual({ spent: 2000, owed: 0, now: { planned: 35000, available: 35000, balance: 33000, difference: 2500, covered: 35500, shortfall: 0, overspent: [] } });
      await moves("2026-11-02");
      expect((await state()).now).toMatchObject({ available: 35000, balance: 31000, difference: 5000 });
    });

    test("a ticket counts in its outing's termijn", async () => {
      await start();
      const later = await repository.createOuting({ name: "Concert", date: "2026-12-05" });
      await repository.createSpending({ description: "Ticket", amount: 30, date: "2026-10-30", outingId: later.id }, day);
      await balance(420);
      expect(await state()).toMatchObject({ spent: 0, now: { available: 35000, balance: 35000, difference: -3000 } });
      expect(await state(parseDay("2026-12-01"))).toEqual({ spent: 3000, owed: 0, now: null });
    });

    test("history of a pot, paid before it started, changes nothing", async () => {
      const { boodschappen, vakantie } = await start();
      const concert = await repository.createOuting({ name: "Concert", date: "2026-11-05" });
      await repository.createSpending({ description: "Ticket", amount: 30, date: "2026-10-10", outingId: concert.id, potId: boodschappen.id }, day);
      await repository.createSpending({ description: "Hotel", amount: 45, date: "2026-10-10", outingId: concert.id, potId: vakantie.id }, day);
      await balance(450);
      expect((await state()).now).toMatchObject({ available: 35000, difference: 0 });
    });

    test("money from before the termijn is a difference, not Over's; an earlier termijn or no balance has no amount", async () => {
      await start();
      expect((await state()).now).not.toBeNull();
      await repository.createSpending({ description: "Vorige", amount: 9, date: "2026-10-20" }, day);
      await balance(470);
      expect((await state()).now).toMatchObject({ available: 35000, difference: 2000 });
      expect(await state(parseDay("2026-10-01"))).toEqual({ spent: 900, owed: 0, now: null });
      for (const { id } of await repository.listBalances({ account: "current" })) await repository.deleteBalance(id);
      expect((await state()).now).toBeNull();
      await balance(470);
      expect((await state()).now).toMatchObject({ available: 35000, difference: 2000 });
    });
  });

  test("overview expenses carry their note", async () => {
    await repository.createExpense({ name: "Telefoon", account: "current", amount: 20, cycle: monthly(15), note: "Loopt af" });
    await repository.createExpense({ name: "Sport", account: "current", amount: 30, cycle: monthly(16) });
    expect(serializeOverview(await repository.overview(today)).fixed.expenses).toMatchObject([
      { name: "Telefoon", note: "Loopt af" },
      { name: "Sport", note: null },
    ]);
  });

  test("settings: the leftover savings account must exist and is cleared when the account goes", async () => {
    const transfers = (await repository.getSettings()).transfers;
    await expect(repository.putSettings({ transfers, leftoverAccountId: 99 })).rejects.toThrow("savings account 99 does not exist");
    const account = await repository.createSavingsAccount({ name: "Spaar" }, today);
    await repository.putSettings({ transfers, leftoverAccountId: account.id });
    expect((await repository.getSettings()).leftoverAccountId).toBe(account.id);
    await repository.putSettings({ transfers });
    expect((await repository.getSettings()).leftoverAccountId).toBe(account.id);
    await repository.deleteSavingsAccount(account.id);
    expect((await repository.getSettings()).leftoverAccountId).toBeNull();
  });
});
