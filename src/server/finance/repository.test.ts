import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, spyOn, test } from "bun:test";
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
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { createRepository, type Repository } from "./repository";

let repository: Repository;
let db: ReturnType<typeof drizzle<typeof schema>>;
const today = parseDay("2026-10-25");

beforeEach(() => {
  db = drizzle(new Database(":memory:"), { schema });
  migrate(db, { migrationsFolder: "./drizzle" });
  repository = createRepository(db);
});

/** A line skipped by an old booking: new bookings can't skip. */
const insertSkipped = (
  key: string,
  date: string,
  cents: number,
  reason = "Eigen rekening",
) =>
  db
    .insert(schema.bookedLine)
    .values({ key, date, amount: cents, skipReason: reason })
    .run();

const monthly = (day: number) => ({ type: "monthly", day }) as const;

describe("repository", () => {
  test("only one main income", () => {
    const a = repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const b = repository.createIncome({ name: "Bijbaan", amount: 100, cycle: monthly(10), main: true });
    expect(repository.getIncome(a.id).main).toBe(false);
    expect(repository.getIncome(b.id).main).toBe(true);
    repository.updateIncome(a.id, { main: true }, today);
    expect(repository.getIncome(b.id).main).toBe(false);
  });

  test("amounts survive the round trip through cents", () => {
    const expense = repository.createExpense({ name: "Telefoon", amount: 12.34, cycle: monthly(5), account: "fixed" });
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

  test("scenarios: the overview only uses items of the real one", () => {
    const [real] = repository.listScenarios();
    expect(real).toMatchObject({ name: "Huidig", real: true });
    const other = repository.createScenario({ name: "Ander huis" });
    repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    repository.createExpense({ name: "Sport", amount: 30, cycle: monthly(1), account: "current" });
    repository.createExpense({ name: "Hier", amount: 50, cycle: monthly(1), account: "current", scenarioIds: [real.id] });
    repository.createExpense({ name: "Daar", amount: 400, cycle: monthly(1), account: "current", scenarioIds: [other.id] });
    expect(repository.overview(today).expenses.map((line) => line.name).sort()).toEqual(["Hier", "Sport"]);

    repository.updateScenario(other.id, { real: true });
    expect(repository.realScenarioId()).toBe(other.id);
    expect(repository.overview(today).expenses.map((line) => line.name).sort()).toEqual(["Daar", "Sport"]);
    expect(() => repository.updateScenario(other.id, { real: false })).toThrow(HttpError);
    expect(() => repository.deleteScenario(other.id)).toThrow(HttpError);
  });

  test("deleting a scenario deletes its own items, others lose it", () => {
    const [real] = repository.listScenarios();
    const other = repository.createScenario({ name: "Ander huis" });
    const only = repository.createExpense({ name: "Daar", amount: 400, cycle: monthly(1), account: "current", scenarioIds: [other.id] });
    const both = repository.createExpense({
      name: "Beide",
      amount: 10,
      cycle: monthly(1),
      account: "current",
      scenarioIds: [real.id, other.id],
    });
    expect(() => repository.createExpense({ name: "X", amount: 1, cycle: monthly(1), account: "current", scenarioIds: [99] })).toThrow(
      HttpError,
    );
    repository.deleteScenario(other.id);
    expect(() => repository.getExpense(only.id)).toThrow(HttpError);
    expect(repository.getExpense(both.id).scenarioIds).toEqual([real.id]);
    expect(repository.listScenarios()).toHaveLength(1);
  });

  describe("deleting a scenario follows the rules of deleting its items", () => {
    /** The first scenario, no longer the real one: its items have history. */
    function formerScenario() {
      const old = repository.realScenarioId();
      const next = repository.createScenario({ name: "Nieuw", real: true });
      return { old, next: next.id, scenarioIds: [old] };
    }
    const refused = (id: number, message: RegExp) => {
      expect(() => repository.deleteScenario(id)).toThrow(message);
      expect(repository.listScenarios()).toHaveLength(2);
    };

    test("booked lines and transfers keep their expense and income", () => {
      const real = repository.realScenarioId();
      const phone = repository.createExpense({ name: "Telefoon", amount: 20, cycle: monthly(5), account: "current", scenarioIds: [real] });
      const salary = repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), scenarioIds: [real] });
      const shared = repository.createExpense({ name: "Sport", amount: 30, cycle: monthly(1), account: "current" });
      repository.book([{ lines: [{ key: "phone", date: "2026-10-05", amount: -20 }], plan: { kind: "expense", expenseId: phone.id, date: "2026-10-05" } }], today);
      repository.book([{ lines: [{ key: "salary", date: "2026-09-25", amount: 500 }], plan: { kind: "income", incomeId: salary.id, date: "2026-09-25" } }], today);
      const { old, next } = formerScenario();
      repository.updateExpense(shared.id, { scenarioIds: [old, next] }, today);

      refused(old, /Income \d+ has booked lines/);
      expect(repository.getExpense(shared.id).scenarioIds).toEqual([old, next]);
      repository.updateIncome(salary.id, { scenarioIds: [old, next] }, today);
      refused(old, /Expense \d+ has booked lines/);
      repository.updateExpense(phone.id, { scenarioIds: [old, next] }, today);
      repository.deleteScenario(old);
      expect(repository.getExpense(phone.id).scenarioIds).toEqual([next]);
      expect(repository.listBookedLines()).toHaveLength(2);
    });

    test("an income a transfer takes its amount from", () => {
      const { old, scenarioIds } = formerScenario();
      const salary = repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), scenarioIds });
      repository.putSettings({ transfers: [{ name: "Vast", cycle: monthly(25), amount: { income: salary.id } }] });
      refused(old, /linked to a transfer/);
    });

    test("a pot with top-ups stays; without them its spendings lose it", () => {
      const { old, scenarioIds } = formerScenario();
      const pot = repository.createPot({ name: "Tech", amountPerTerm: 10, from: "2026-09-01", scenarioIds }, today);
      const spending = repository.createSpending({ date: "2026-10-02", amount: 5, description: "Kabel", potId: pot.id }, today);
      const topUp = repository.createPotTopUp({ potId: pot.id, date: "2026-10-03", amount: 50, description: "Bijstorting" }, today);
      refused(old, /has top-ups/);
      expect(repository.getSpending(spending.id).potId).toBe(pot.id);
      repository.deletePotTopUp(topUp.id);
      repository.deleteScenario(old);
      expect(repository.listPots()).toEqual([]);
      expect(repository.getSpending(spending.id).potId).toBeNull();
    });

    test("a savings account loses the scenario, or blocks when it has no other", () => {
      const { old, next, scenarioIds } = formerScenario();
      const account = repository.createSavingsAccount({ name: "Buffer", scenarioIds }, today);
      refused(old, /only in this scenario/);
      repository.updateSavingsAccount(account.id, { scenarioIds: [old, next] });
      repository.deleteScenario(old);
      expect(repository.getSavingsAccount(account.id).scenarioIds).toEqual([next]);
    });
  });

  test.skipIf(!["debug", "info"].includes(env.LOG_LEVEL))("booking logs ids and counts, never keys, amounts or descriptions", () => {
    const info = spyOn(console, "log").mockImplementation(() => undefined);
    try {
      const [booked] = repository.book(
        [{ lines: [{ key: "secret-key", date: "2026-10-05", amount: -20 }], spending: { date: "2026-10-05", amount: 20, description: "Telefoon" } }],
        today,
      );
      repository.rebook({ keys: ["secret-key"], booking: { plan: { kind: "fixed" } } }, today);
      repository.deleteBookedLine("secret-key");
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

  test("savings accounts: first checkpoint, latest one is the balance, deleted with the account", () => {
    const [real] = repository.listScenarios();
    const account = repository.createSavingsAccount(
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
    repository.createBalance({ account: "savings", savingsAccountId: account.id, amount: 900, date: "2026-10-20" }, today);
    expect(repository.getSavingsAccount(account.id).balance?.amount).toBe(900);
    expect(() =>
      repository.createBalance({ account: "savings", savingsAccountId: 99, amount: 1 }, today),
    ).toThrow(HttpError);
    repository.deleteSavingsAccount(account.id);
    expect(repository.listSavingsAccounts()).toEqual([]);
    expect(repository.listBalances({ account: "savings" })).toEqual([]);
  });

  test("latest checkpoint: without a time is the end of the day", () => {
    const account = repository.createSavingsAccount({ name: "Buffer", balance: { amount: 100, date: "2026-10-20" } }, today);
    repository.createBalance({ account: "savings", savingsAccountId: account.id, amount: 300, date: "2026-10-20", time: "10:00" }, today);
    expect(repository.getSavingsAccount(account.id).balance).toEqual({ amount: 100, date: "2026-10-20", time: null });
    expect(repository.listBalances({ account: "savings" }).map((b) => b.amount)).toEqual([100, 300]);
  });

  test("savings accounts: IBAN normalized and unique", () => {
    const buffer = repository.createSavingsAccount(savingsAccountCreate.parse({ name: "Buffer", iban: "nl91 abna 0417 1643 00" }), today);
    expect(buffer.iban).toBe("NL91ABNA0417164300");
    expect(() =>
      repository.createSavingsAccount(savingsAccountCreate.parse({ name: "Vakantie", iban: "NL91ABNA0417164300" }), today),
    ).toThrow("IBAN");
    const holiday = repository.createSavingsAccount({ name: "Vakantie" }, today);
    expect(() => repository.updateSavingsAccount(holiday.id, { iban: "NL91ABNA0417164300" })).toThrow("IBAN");
    expect(repository.updateSavingsAccount(buffer.id, { iban: null }).iban).toBeNull();
  });

  test("bookings: savings transfers on both accounts, once; deleting one frees its lines", () => {
    const buffer = repository.createSavingsAccount(
      { name: "Buffer", iban: "NL91ABNA0417164300", balance: { amount: 1000, date: "2026-10-01" } },
      today,
    );
    repository.createBalance({ account: "current", amount: 100, date: "2026-10-01" }, today);
    const line = (key: string, date: string, amount: number) => ({ key, date, amount });
    const [fromSavings, toSavings] = repository.book(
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
    expect(repository.listBookedLines().map((l) => l.savingsTransferId)).toEqual([fromSavings!.id, fromSavings!.id, toSavings!.id]);
    expect(() => repository.book([{ lines: [line("a", "2026-10-05", 60)], skip: "x" }], today)).toThrow("Al geboekt");
    expect(() => repository.book([{ lines: [line("d", "2026-10-05", 1)], savings: { account: "Vakantie", description: "x" } }], today)).toThrow(
      "[0].savings.account",
    );
    expect(() => repository.deleteBookedLine("c")).toThrow("savings transfer");

    const current = repository.reconcile("current", null, parseDay("2026-10-01"), today, today);
    expect(current.expected).toBe(10000 + 10000 - 3000);
    expect(current.since.map((c) => [c.kind, c.name, c.amount])).toEqual([
      ["fromSavings", "Buffer: Opnemen", 10000],
      ["toSavings", "Buffer: Sparen", -3000],
    ]);
    const savings = repository.reconcile("savings", buffer.id, parseDay("2026-10-01"), today, today);
    expect(savings.expected).toBe(100000 - 10000 + 3000);
    expect(savings.since.map((c) => c.kind)).toEqual(["toCurrent", "fromCurrent"]);
    expect(repository.getSavingsAccount(buffer.id).transfers.map((t) => t.amount)).toEqual([-30, 100]);

    repository.deleteSavingsTransfer(fromSavings!.id);
    expect(repository.listBookedLines().map((l) => l.key)).toEqual(["c"]);
    repository.deleteSavingsAccount(buffer.id);
    expect(repository.listBookedLines()).toEqual([]);
    expect(repository.listSavingsTransfers()).toEqual([]);
  });

  test("rebook: an old skipped line becomes a savings transfer, a spending's lines move together", () => {
    const buffer = repository.createSavingsAccount({ name: "Buffer" }, today);
    insertSkipped("own", "2026-10-03", -10000);
    const line = (key: string, amount: number) => ({
      key,
      date: "2026-10-03",
      amount,
    });
    const [beer] = repository.book(
      [
        {
          lines: [line("beer", -5), line("beer2", -1)],
          spending: { description: "Bier", amount: 6 },
        },
      ],
      today,
    );
    expect(repository.countSkippedLines()).toBe(1);

    expect(() =>
      repository.rebook(
        { keys: ["nope"], booking: { plan: { kind: "fixed" } } },
        today,
      ),
    ).toThrow("not booked: nope");
    expect(() =>
      repository.rebook(
        {
          keys: ["own"],
          booking: { savings: { account: 99, description: "x" } },
        },
        today,
      ),
    ).toThrow("booking.savings.account");
    const transfer = repository.rebook(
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
      repository.listBookedLines().find((l) => l.key === "own"),
    ).toMatchObject({ skip: null, savingsTransferId: transfer!.id });
    expect(repository.countSkippedLines()).toBe(0);

    // Another line of the same spending must come along.
    expect(() =>
      repository.rebook(
        { keys: ["beer"], booking: { plan: { kind: "fixed" } } },
        today,
      ),
    ).toThrow(`line beer2 also belongs to spending ${beer!.id}`);
    // Atomic: a bad new booking keeps the old one.
    expect(() =>
      repository.rebook(
        {
          keys: ["beer", "beer2"],
          booking: { spending: { description: "x", amount: 6, outingId: 99 } },
        },
        today,
      ),
    ).toThrow("booking.spending.outingId");
    expect(repository.listSpendings()).toHaveLength(1);
    const coffee = repository.rebook(
      {
        keys: ["beer", "beer2"],
        booking: { spending: { description: "Koffie", amount: 6 } },
      },
      today,
    );
    expect(repository.listSpendings().map((s) => s.description)).toEqual([
      "Koffie",
    ]);
    expect(
      repository
        .listBookedLines()
        .filter((l) => l.spendingId === coffee!.id)
        .map((l) => l.key),
    ).toEqual(["beer", "beer2"]);

    // The transfer goes when its line is rebooked; a plan link returns null.
    expect(
      repository.rebook(
        { keys: ["own"], booking: { plan: { kind: "fixed" } } },
        today,
      ),
    ).toBeNull();
    expect(repository.listSavingsTransfers()).toEqual([]);
    expect(
      repository.listBookedLines().find((l) => l.key === "own"),
    ).toMatchObject({ plan: { kind: "fixed" }, savingsTransferId: null });
  });

  test("reconcile a savings account: planned withdrawals only after today", () => {
    const buffer = repository.createSavingsAccount(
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
    expect(repository.reconcile("savings", buffer.id, today, today, today).expected).toBe(100000);
    const ahead = repository.reconcile("savings", buffer.id, today, parseDay("2026-11-30"), today);
    expect(ahead.since.map((c) => c.name)).toEqual(["Straks"]);
    expect(ahead.expected).toBe(90000);
  });

  test("checkpoints can't be in the future", () => {
    expect(() => repository.createBalance({ account: "current", amount: 1, date: "2026-10-26" }, today)).toThrow(HttpError);
  });

  test("reconcile the current account: plan, spendings and the checkpoint before", () => {
    repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(20), main: true });
    repository.createSpending({ date: "2026-10-21", time: "13:00", amount: 30, description: "Lunch" }, today);
    repository.createSpending({ date: "2026-10-21", time: "20:00", amount: 10, description: "Drinken" }, today);
    repository.createBalance({ account: "current", amount: 100, date: "2026-10-19" }, today);
    repository.createBalance({ account: "current", amount: 560, date: "2026-10-21", time: "18:00" }, today);
    const result = repository.reconcile("current", null, parseDay("2026-10-18"), today, today);
    expect(result.checkpoints.map((c) => [c.amount, c.expected])).toEqual([
      [10000, null],
      [56000, 57000],
    ]);
    expect(result.expected).toBe(55000);
    expect(result.days[0]?.balance).toBeNull();
  });

  test("plan links: item active in the real scenario, a real occurrence, the right sign", () => {
    const other = repository.createScenario({ name: "Ander huis" });
    const salary = repository.createIncome({
      name: "Salaris",
      amount: 500,
      cycle: monthly(25),
      main: true,
    });
    const phone = repository.createExpense({
      name: "Telefoon",
      amount: 20,
      cycle: monthly(10),
      account: "current",
    });
    const insurance = repository.createExpense({
      name: "Verzekering",
      amount: 30,
      cycle: monthly(5),
      account: "fixed",
    });
    const old = repository.createIncome({
      name: "Oud",
      amount: 1,
      cycle: monthly(1),
      active: false,
    });
    const elsewhere = repository.createIncome({
      name: "Daar",
      amount: 1,
      cycle: monthly(1),
      scenarioIds: [other.id],
    });
    repository.putSettings({
      transfers: [
        { name: "Naar vaste lasten", cycle: monthly(26), amount: 20 },
      ],
    });
    const book = (amount: number, plan: PlanBooking) =>
      repository.book(
        [{ lines: [{ key: "x", date: "2026-10-10", amount }], plan }],
        today,
      );

    expect(() =>
      book(500, { kind: "income", incomeId: 99, date: "2026-09-25" }),
    ).toThrow("[0].plan.incomeId: income 99 does not exist");
    expect(() =>
      book(1, { kind: "income", incomeId: old.id, date: "2026-10-01" }),
    ).toThrow(`income ${old.id} is inactive`);
    expect(() =>
      book(1, { kind: "income", incomeId: elsewhere.id, date: "2026-10-01" }),
    ).toThrow("not in the real scenario");
    expect(() =>
      book(500, { kind: "income", incomeId: salary.id, date: "2026-10-24" }),
    ).toThrow(
      `[0].plan.date: 2026-10-24 is not a day of income ${salary.id} (Salaris); nearest: 2026-09-25, 2026-10-25, 2026-11-25`,
    );
    expect(() =>
      book(-500, { kind: "income", incomeId: salary.id, date: "2026-10-25" }),
    ).toThrow(
      "[0].lines[0].amount: -500 doesn't fit income, which is money in (positive)",
    );
    expect(() =>
      book(-30, {
        kind: "expense",
        expenseId: insurance.id,
        date: "2026-10-05",
      }),
    ).toThrow("fixed-costs account");
    expect(() =>
      book(20, { kind: "expense", expenseId: phone.id, date: "2026-10-10" }),
    ).toThrow("money out");
    expect(() =>
      book(20, { kind: "refund", expenseId: phone.id, date: "2026-10-10" }),
    ).toThrow(
      `is not a refund day (the day before a due day) of expense ${phone.id} (Telefoon); nearest: 2026-09-09, 2026-10-09, 2026-11-09`,
    );
    expect(() =>
      book(-20, { kind: "transfer", transfer: "Sparen", date: "2026-10-26" }),
    ).toThrow(
      'no transfer "Sparen" in the settings; there are "Naar vaste lasten"',
    );
    expect(() =>
      book(-20, {
        kind: "transfer",
        transfer: "Naar vaste lasten",
        date: "2026-10-25",
      }),
    ).toThrow("nearest: 2026-09-26, 2026-10-26");
    expect(repository.listBookedLines()).toEqual([]);

    expect(
      book(20, { kind: "refund", expenseId: phone.id, date: "2026-10-09" }),
    ).toEqual([null]);
    expect(repository.listBookedLines()[0].plan).toEqual({
      kind: "refund",
      expenseId: phone.id,
      date: "2026-10-09",
    });

    // A reversal (refunded incasso) may link the same occurrence, as long as the total still goes the right way.
    const due = { kind: "expense", expenseId: phone.id, date: "2026-10-10" } as const;
    const bookLine = (key: string, amount: number) =>
      repository.book([{ lines: [{ key, date: "2026-10-12", amount }], plan: due }], today);
    bookLine("paid", -20);
    expect(bookLine("reversed", 20)).toEqual([null]);
    expect(() => bookLine("too-much", 5)).toThrow(
      "with the lines already linked this expense adds up to 5, but it is money out (negative)",
    );

    // Linked items can't go; deactivating is fine.
    expect(() => repository.deleteExpense(phone.id)).toThrow(
      "has booked lines linked",
    );
    repository.updateExpense(phone.id, { active: false }, today);
    expect(() =>
      repository.replaceConfig({ ...repository.getConfig(), expenses: [] }, today),
    ).toThrow("has booked lines linked");
    repository.book(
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
    expect(() =>
      repository.putSettings({
        transfers: [{ name: "Anders", cycle: monthly(26), amount: 20 }],
      }),
    ).toThrow('Transfer "Naar vaste lasten" has booked lines linked');
    repository.deleteBookedLine("t");
    repository.putSettings({
      transfers: [{ name: "Anders", cycle: monthly(26), amount: 20 }],
    });
  });

  test("expense bounds: links outside them are rejected, and new bounds can't drop linked occurrences", () => {
    const phone = repository.createExpense({
      name: "Telefoon",
      amount: 20,
      cycle: monthly(10),
      account: "current",
      from: "2026-10-10",
      until: "2026-12-10",
    });
    expect(repository.getExpense(phone.id)).toMatchObject({ from: "2026-10-10", until: "2026-12-10" });
    const book = (key: string, amount: number, plan: PlanBooking) =>
      repository.book([{ lines: [{ key, date: plan.kind === "fixed" ? "2026-10-10" : plan.date, amount }], plan }], today);

    // The refund the day before `from` never happened; the payment on `from` did.
    expect(() => book("r", 20, { kind: "refund", expenseId: phone.id, date: "2026-10-09" })).toThrow(
      `[0].plan.date: 2026-10-09 is outside expense ${phone.id} (Telefoon), which runs from 2026-10-10 until 2026-12-10`,
    );
    expect(() => book("p", -20, { kind: "expense", expenseId: phone.id, date: "2027-01-10" })).toThrow(
      "is outside expense",
    );
    book("p", -20, { kind: "expense", expenseId: phone.id, date: "2026-10-10" });
    book("r", 20, { kind: "refund", expenseId: phone.id, date: "2026-11-09" });

    expect(() => repository.updateExpense(phone.id, { from: "2026-11-01" }, today)).toThrow(
      `Expense ${phone.id} has booked lines linked to 2026-10-10 (expense), outside from 2026-11-01 until 2026-12-10`,
    );
    expect(() => repository.updateExpense(phone.id, { until: "2026-11-08" }, today)).toThrow(
      "linked to 2026-11-09 (refund)",
    );
    expect(() => repository.updateExpense(phone.id, { from: "2027-01-01" }, today)).toThrow(
      "until: 2026-12-10 is before from 2027-01-01",
    );
    const config = repository.getConfig();
    expect(() =>
      repository.replaceConfig({
        ...config,
        expenses: config.expenses.map((item) => ({ ...item, until: "2026-10-31" })),
      }, today),
    ).toThrow("expenses[0]: Expense");
    expect(repository.getExpense(phone.id).until).toBe("2026-12-10");

    // Widening or clearing is fine.
    expect(repository.updateExpense(phone.id, { from: null, until: "2026-11-09" }, today)).toMatchObject({
      from: null,
      until: "2026-11-09",
    });
  });

  test("reconcile: linked lines replace their planned occurrence on both accounts", () => {
    const salary = repository.createIncome({
      name: "Salaris",
      amount: 500,
      cycle: monthly(20),
      main: true,
    });
    const phone = repository.createExpense({
      name: "Telefoon",
      amount: 20,
      cycle: monthly(15),
      account: "current",
    });
    repository.putSettings({
      transfers: [
        { name: "Naar vaste lasten", cycle: monthly(21), amount: 20 },
      ],
    });
    repository.createBalance(
      { account: "current", amount: 100, date: "2026-10-01" },
      today,
    );
    repository.createBalance(
      { account: "fixed", amount: 50, date: "2026-10-01" },
      today,
    );
    const line = (key: string, date: string, amount: number) => ({
      key,
      date,
      amount,
    });
    repository.book(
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
    repository.book(
      [
        {
          lines: [line("p2", "2026-10-16", -0.3)],
          plan: { kind: "expense", expenseId: phone.id, date: "2026-10-15" },
        },
      ],
      today,
    );
    repository.createBalance(
      { account: "current", amount: 560, date: "2026-10-23" },
      today,
    );

    const current = repository.reconcile(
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

    const fixed = repository.reconcile(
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

  test("excluded categories: stored, editable, counted out of insights only", () => {
    const lent = repository.createCategory({
      name: "Voorgeschoten",
      excluded: true,
    });
    expect(lent).toMatchObject({ name: "Voorgeschoten", excluded: true });
    const food = repository
      .listCategories()
      .find((c) => c.name !== "Voorgeschoten")!;
    expect(food.excluded).toBe(false);
    expect(
      repository.updateCategory(food.id, { excluded: true }),
    ).toMatchObject({ name: food.name, excluded: true });
    expect(
      repository.updateCategory(food.id, {
        name: "Boodschappen",
        excluded: false,
      }),
    ).toEqual({ id: food.id, name: "Boodschappen", excluded: false });
    expect(() => repository.updateCategory(999, { excluded: true })).toThrow(
      "not found",
    );

    repository.createBalance(
      { account: "current", amount: 100, date: "2026-10-01" },
      today,
    );
    repository.createSpending(
      {
        date: "2026-10-02",
        amount: 30,
        description: "Concertkaartje",
        categoryId: lent.id,
      },
      today,
    );
    repository.createSpending(
      {
        date: "2026-10-02",
        amount: 10,
        description: "Lunch",
        categoryId: food.id,
      },
      today,
    );
    const spendings = repository.listSpendings();
    expect(
      counted(spendings, repository.listCategories()).map((s) => s.description),
    ).toEqual(["Lunch"]);
    // Balances keep them.
    expect(
      repository.reconcile(
        "current",
        null,
        parseDay("2026-10-01"),
        today,
        today,
      ).expected,
    ).toBe(10000 - 4000);
  });

  test("missing records give 404", () => {
    expect(() => repository.updateExpense(42, { amount: 1 }, today)).toThrow(HttpError);
    expect(() => repository.deleteIncome(42)).toThrow(HttpError);
  });

  test("replaceConfig updates by id, inserts new and deletes missing", () => {
    const keep = repository.createExpense({ name: "Sport", amount: 30.5, cycle: monthly(1), account: "fixed" });
    repository.createExpense({ name: "Weg", amount: 1, cycle: monthly(1), account: "fixed" });
    repository.replaceConfig({
      settings: { transfers: [{ name: "T", cycle: monthly(25), amount: 300 }] },
      incomes: [{ name: "Salaris", amount: 500, cycle: monthly(25), main: true }],
      expenses: [
        { id: keep.id, name: "Sport plus", amount: 35, cycle: monthly(1), account: "fixed" },
        { name: "Streaming", amount: 10, cycle: monthly(1), account: "fixed" },
      ],
    }, today);
    const config = repository.getConfig();
    expect(config.settings.transfers[0]?.amount).toBe(300);
    expect(config.expenses.map((e) => [e.id === keep.id, e.name])).toEqual([
      [true, "Sport plus"],
      [false, "Streaming"],
    ]);
    expect(config.incomes).toHaveLength(1);
  });

  test("replaceConfig with an unknown id changes nothing", () => {
    repository.createExpense({ name: "Sport", amount: 30.5, cycle: monthly(1), account: "fixed" });
    expect(() =>
      repository.replaceConfig({
        settings: { transfers: [{ name: "T", cycle: monthly(25), amount: "auto" }] },
        incomes: [],
        expenses: [{ id: 999, name: "X", amount: 1, cycle: monthly(1), account: "fixed" }],
      }, today),
    ).toThrow("expenses[0].id");
    expect(repository.listExpenses().map((e) => e.name)).toEqual(["Sport"]);
  });

  test("overview uses active items and the latest balance up to that day", () => {
    repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    repository.createExpense({ name: "Telefoon", amount: 20, cycle: monthly(16), account: "fixed" });
    repository.createExpense({ name: "Oud", amount: 99, cycle: monthly(16), account: "fixed", active: false });
    repository.createBalance({ account: "current", amount: 100, date: "2026-10-25" }, today);
    repository.createBalance({ account: "current", amount: 999, date: "2026-10-30" }, parseDay("2026-10-30"));
    const o = repository.overview(today);
    expect(o.expenses.map((line) => line.name)).toEqual(["Telefoon"]);
    expect(o.current?.balance).toBe(10000);
    expect(o.fixed).toBeUndefined();
  });

  test("a transfer takes a whole income; that income can't be deleted", () => {
    const bijbaan = repository.createIncome({ name: "Bijbaan", amount: 100, cycle: monthly(20) });
    repository.createExpense({ name: "Huur", amount: 150, cycle: monthly(28), account: "current" });
    expect(() =>
      repository.putSettings({ transfers: [{ name: "X", cycle: monthly(21), amount: { income: 999 } }] }),
    ).toThrow("income 999 does not exist");
    repository.putSettings({
      transfers: [
        { name: "Na bijbaan", cycle: monthly(21), amount: { income: bijbaan.id } },
        { name: "Rest", cycle: monthly(25), amount: "auto" },
      ],
    });
    expect(repository.transfers(today).map((t) => [t.name, t.amount])).toEqual([
      ["Na bijbaan", 10000],
      ["Rest", 5000],
    ]);
    expect(() => repository.deleteIncome(bijbaan.id)).toThrow("linked to a transfer");
  });

  test("default categories are seeded", () => {
    expect(repository.listCategories().map((c) => c.name)).toEqual([
      "Drinken",
      "Eten",
      "Overig",
      "Tech/opleiding",
      "Tickets",
      "Vervoer",
    ]);
  });

  test("spending takes the counterparty's category unless given", () => {
    const drinks = repository.listCategories().find((c) => c.name === "Drinken")!;
    const food = repository.listCategories().find((c) => c.name === "Eten")!;
    const cafe = repository.createCounterparty(
      counterpartyCreate.parse({
        name: "Café",
        ibans: ["nl91 abna 0417 1643 00"],
        names: ["Café Centrum"],
        categoryId: drinks.id,
      }),
    );
    expect(cafe).toMatchObject({ ibans: ["NL91ABNA0417164300"], names: ["café centrum"], handling: "ask" });
    const party = repository.createOuting({ name: "Verjaardag", date: "2026-11-07" });
    const beer = repository.createSpending(
      { description: "Bier", amount: 12.5, counterpartyId: cafe.id, outingId: party.id },
      today,
    );
    expect(beer).toMatchObject({ categoryId: drinks.id, date: "2026-10-25", amount: 12.5 });
    const fries = repository.createSpending(
      { description: "Friet", amount: 8, counterpartyId: cafe.id, categoryId: food.id, outingId: party.id },
      today,
    );
    expect(fries.categoryId).toBe(food.id);
    expect(repository.listSpendings({ outingId: party.id })).toHaveLength(2);
  });

  test("a multi-day outing's last day needs a date before it, also merged on PATCH", () => {
    const trip = repository.createOuting({ name: "Citytrip", date: "2026-10-17", endDate: "2026-10-21" });
    expect(trip).toMatchObject({ date: "2026-10-17", endDate: "2026-10-21" });
    expect(repository.createOuting({ name: "Festival", date: "2026-07-04", endDate: "2026-07-04" }).endDate).toBeNull();
    expect(repository.createOuting({ name: "Kroegavond", date: "2026-07-04" }).endDate).toBeNull();
    expect(() => repository.createOuting({ name: "Kamp", endDate: "2026-07-04" })).toThrow("endDate: needs a date");
    expect(() => repository.createOuting({ name: "Kamp", date: "2026-07-04", endDate: "2026-07-01" })).toThrow(
      "endDate: 2026-07-01 is before date 2026-07-04",
    );

    expect(() => repository.updateOuting(trip.id, { date: null })).toThrow("endDate: needs a date");
    expect(() => repository.updateOuting(trip.id, { date: "2026-10-22" })).toThrow("is before date 2026-10-22");
    expect(repository.updateOuting(trip.id, { date: "2026-10-18" })).toMatchObject({
      date: "2026-10-18",
      endDate: "2026-10-21",
    });
    expect(repository.updateOuting(trip.id, { endDate: "2026-10-18" }).endDate).toBeNull();
    expect(repository.updateOuting(trip.id, { endDate: "2026-10-20" }).endDate).toBe("2026-10-20");
    expect(repository.updateOuting(trip.id, { name: "Citytrip!" })).toMatchObject({ endDate: "2026-10-20" });
    expect(repository.updateOuting(trip.id, { date: null, endDate: null })).toMatchObject({ date: null, endDate: null });
  });

  test("deleting an outing or category keeps its spendings", () => {
    const category = repository.createCategory({ name: "Tijdelijk" });
    const outing = repository.createOuting({ name: "Kroegavond" });
    const spending = repository.createSpending(
      { description: "Bier", amount: 6, date: "2026-11-03", categoryId: category.id, outingId: outing.id },
      today,
    );
    repository.deleteOuting(outing.id);
    repository.deleteCategory(category.id);
    expect(repository.getSpending(spending.id)).toMatchObject({ outingId: null, categoryId: null });
  });

  test("unknown references and duplicates are rejected", () => {
    expect(() => repository.createSpending({ description: "X", amount: 1, outingId: 99 }, today)).toThrow("outingId");
    expect(() => repository.createCategory({ name: "Eten" })).toThrow("already exists");
    const a = repository.createCounterparty({ name: "A", ibans: ["NL91ABNA0417164300"], names: ["shop"] });
    expect(() => repository.createCounterparty({ name: "B", ibans: ["NL91ABNA0417164300"] })).toThrow("hoort al bij A");
    expect(() => repository.createCounterparty({ name: "B", names: ["shop"] })).toThrow("hoort al bij A");
    expect(repository.listCounterparties().map((c) => c.name)).toEqual(["A"]);
    // Replacing its own aliases is fine; omitted kinds stay.
    expect(repository.updateCounterparty(a.id, { names: ["shop", "shop 2"] })).toMatchObject({
      ibans: ["NL91ABNA0417164300"],
      names: ["shop", "shop 2"],
    });
    repository.deleteCounterparty(a.id);
    expect(repository.createCounterparty({ name: "B", names: ["shop"] }).names).toEqual(["shop"]);
  });

  test("bookings: lines become a spending or a plan item, once; skipping is gone", () => {
    const line = (key: string, amount: number) => ({
      key,
      date: "2026-11-01",
      amount,
    });
    expect(() =>
      repository.book(
        [{ lines: [line("c", -30)], skip: "Vaste lasten" }],
        today,
      ),
    ).toThrow("[0].skip: skipping is no longer possible");
    const [beer, gym] = repository.book(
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
    expect(repository.listBookedLines({ from: "2026-11-01" })).toEqual([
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
    expect(() =>
      repository.book(
        [
          { lines: [line("d", -1)], plan: { kind: "fixed" } },
          { lines: [line("a", -3.5)], plan: { kind: "fixed" } },
        ],
        today,
      ),
    ).toThrow("Al geboekt: a");
    expect(() => repository.book([{ lines: [line("d", -1)], spending: { description: "X", amount: 1, outingId: 99 } }], today)).toThrow(
      "outingId",
    );
    expect(repository.listBookedLines().map((l) => l.key)).toEqual(["a", "b", "c"]);

    // Deleting the spending frees its lines; a plan link is undone directly.
    expect(() => repository.deleteBookedLine("a")).toThrow("spending");
    repository.deleteSpending(beer!.id);
    repository.deleteBookedLine("c");
    expect(repository.listBookedLines()).toEqual([]);
  });

  test("bookings: lines can become a one-off income; deleting it frees them", () => {
    const buyer = repository.createCounterparty({ name: "Koper", handling: "income" });
    const line = (key: string, amount: number) => ({ key, date: "2026-11-02", amount });
    const [bike, beer] = repository.book(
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
    expect(repository.listSpendings()).toHaveLength(1);
    expect(repository.listBookedLines()[0]).toEqual({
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
    expect(() =>
      repository.book(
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
      ),
    ).toThrow("[1].income.counterpartyId");
    expect(repository.listBookedLines().map((l) => l.key)).toEqual(["a", "b"]);

    expect(() => repository.deleteBookedLine("a")).toThrow("one-off income");
    repository.deleteOneOffIncome(bike!.id);
    expect(repository.listBookedLines().map((l) => l.key)).toEqual(["b"]);
    expect(() => repository.getOneOffIncome(bike!.id)).toThrow(HttpError);
  });

  test("one-off incomes: crud, filters, order and counterparty delete", () => {
    const family = repository.createCounterparty({ name: "Familie" });
    const a = repository.createOneOffIncome({ description: "Bijdrage boodschappen", amount: 25, counterpartyId: family.id }, today);
    expect(a).toMatchObject({ date: "2026-10-25", time: null, amount: 25, note: null });
    repository.createOneOffIncome({ description: "Oude fiets verkocht", amount: 40.5, date: "2026-10-25", time: "09:00" }, today);
    repository.createOneOffIncome({ description: "Boek verkocht", amount: 7, date: "2026-11-01" }, today);
    expect(repository.listOneOffIncomes({ to: "2026-10-31" }).map((i) => i.description)).toEqual([
      "Oude fiets verkocht",
      "Bijdrage boodschappen",
    ]);
    expect(repository.listOneOffIncomes({ counterpartyId: family.id }).map((i) => i.id)).toEqual([a.id]);
    expect(repository.updateOneOffIncome(a.id, { amount: 30, note: "Voor de week" })).toMatchObject({ amount: 30, note: "Voor de week" });
    expect(() => repository.updateOneOffIncome(a.id, { counterpartyId: 99 })).toThrow("counterpartyId");
    repository.deleteCounterparty(family.id);
    expect(repository.getOneOffIncome(a.id).counterpartyId).toBeNull();
    expect(() => repository.deleteOneOffIncome(999)).toThrow(HttpError);
  });

  test("reconcile the current account: one-off incomes before and after a checkpoint", () => {
    repository.createBalance({ account: "current", amount: 100, date: "2026-10-19" }, today);
    repository.createOneOffIncome({ date: "2026-10-20", amount: 40, description: "Oude fiets verkocht" }, today);
    repository.createSpending({ date: "2026-10-21", time: "12:00", amount: 10, description: "Lunch" }, today);
    repository.createOneOffIncome({ date: "2026-10-21", time: "17:00", amount: 5, description: "Boek verkocht" }, today);
    repository.createBalance({ account: "current", amount: 135, date: "2026-10-21", time: "18:00" }, today);
    repository.createOneOffIncome({ date: "2026-10-21", time: "19:00", amount: 25, description: "Bijdrage boodschappen" }, today);
    const result = repository.reconcile("current", null, parseDay("2026-10-19"), today, today);
    expect(result.checkpoints.map((c) => [c.amount, c.expected])).toEqual([
      [10000, null],
      [13500, 13500],
    ]);
    expect(result.since).toEqual([
      { day: parseDay("2026-10-21"), time: "19:00", name: "Bijdrage boodschappen", amount: 2500, kind: "oneOffIncome" },
    ]);
    expect(result.expected).toBe(16000);
  });

  test("spending filter by date range", () => {
    for (const date of ["2026-10-31", "2026-11-01", "2026-11-30", "2026-12-01"]) {
      repository.createSpending({ description: date, amount: 1, date }, today);
    }
    expect(repository.listSpendings({ from: "2026-11-01", to: "2026-11-30" }).map((s) => s.date)).toEqual([
      "2026-11-30",
      "2026-11-01",
    ]);
  });

  test("spendings keep their time, latest first within a day, unknown time last", () => {
    for (const time of ["19:47", null, "23:02", undefined]) {
      repository.createSpending({ description: String(time), amount: 1, date: "2026-11-01", time }, today);
    }
    const created = repository.createSpending({ description: "x", amount: 1, date: "2026-11-02", time: "08:15" }, today);
    expect(repository.updateSpending(created.id, { time: null }).time).toBeNull();
    expect(repository.listSpendings({ to: "2026-11-01" }).map((s) => s.time)).toEqual(["23:02", "19:47", null, null]);
  });
});

describe("pots and the buffer account", () => {
  const line = (key: string, date: string, amount: number) => ({ key, date, amount });

  test("pots: crud, scenarios, spendings linked by potId; deleting a pot keeps its spendings", () => {
    const kleding = repository.createPot({ name: "Kleding", amountPerTerm: 20 }, today);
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
    expect(() => repository.createPot({ name: "Fiets", amountPerTerm: 15, scenarioIds: [99] }, today)).toThrow("scenario 99");
    expect(repository.updatePot(kleding.id, { amounts: [{ from: null, amount: 12.5 }], from: "2026-09-01" }, today)).toMatchObject({
      amounts: [{ from: null, amount: 12.5 }],
      from: "2026-09-01",
    });
    expect(() => repository.updatePot(999, { active: false }, today)).toThrow("Pot 999 not found");
    expect(() => repository.updatePot(kleding.id, { until: "2026-08-31" }, today)).toThrow("until: 2026-08-31 is before from");

    const jas = repository.createSpending({ description: "Jas", amount: 50, potId: kleding.id }, today);
    const snack = repository.createSpending({ description: "Snack", amount: 2 }, today);
    expect(jas.potId).toBe(kleding.id);
    expect(snack.potId).toBeNull();
    expect(repository.listSpendings({ potId: kleding.id }).map((s) => s.description)).toEqual(["Jas"]);
    // Pot spendings count in spending stats like any spending.
    expect(counted(repository.listSpendings(), repository.listCategories()).map((s) => s.description)).toEqual(["Snack", "Jas"]);
    expect(() => repository.createSpending({ description: "x", amount: 1, potId: 999 }, today)).toThrow("potId: pot 999");
    expect(() => repository.updateSpending(snack.id, { potId: 999 })).toThrow("potId: pot 999");

    const scenario = repository.createScenario({ name: "Verhuizing" });
    const fiets = repository.createPot({ name: "Fiets", amountPerTerm: 15, scenarioIds: [scenario.id] }, today);
    repository.deleteScenario(scenario.id);
    expect(() => repository.getPot(fiets.id)).toThrow("not found");

    repository.deletePot(kleding.id);
    expect(repository.getSpending(jas.id).potId).toBeNull();
    expect(repository.listPots()).toEqual([]);
  });

  test("buffer: transfers, withdrawals booked and rebooked, reconciled on both accounts; summary and free to spend", () => {
    repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    repository.putSettings({
      transfers: [
        { name: "Vaste lasten", cycle: monthly(25), amount: "auto" },
        { name: "Naar buffer", cycle: monthly(26), amount: "auto", account: "buffer" },
      ],
      bufferIban: "NL91 ABNA 0417 1643 00",
    });
    expect(repository.getSettings().bufferIban).toBe("NL91ABNA0417164300");
    const kleding = repository.createPot({ name: "Kleding", amountPerTerm: 20, from: "2026-09-01" }, today);
    repository.createPot({ name: "Fiets", amountPerTerm: 15, from: "2026-10-01" }, today);
    repository.createPot({ name: "Oud", amountPerTerm: 99, from: "2026-01-01", active: false }, today);
    expect(repository.transfers(today).map((t) => [t.name, t.account, t.amount])).toEqual([
      ["Vaste lasten", "fixed", 0],
      ["Naar buffer", "buffer", 3500],
    ]);

    repository.createBalance({ account: "buffer", amount: 100, date: "2026-09-20" }, today);
    const [, jas, withdrawal] = repository.book(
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
    repository.createSpending({ description: "Sokken", amount: 10, date: "2026-10-12", potId: kleding.id }, today);
    expect(repository.listBookedLines().find((l) => l.key === "w")?.bufferWithdrawalId).toBe(withdrawal!.id);
    expect(() => repository.book([{ lines: [line("x", "2026-10-11", -5)], buffer: { description: "x" } }], today)).toThrow(
      "[0].buffer.amount",
    );
    expect(() => repository.deleteBookedLine("w")).toThrow("buffer withdrawal");

    const buffer = repository.reconcile("buffer", null, parseDay("2026-09-20"), today, today);
    expect(buffer.since.map((c) => [c.kind, c.amount, c.planned ?? false])).toEqual([
      ["fromCurrent", 3600, false],
      ["toCurrent", -3000, false],
    ]);
    expect(buffer.expected).toBe(10000 + 3600 - 3000);
    repository.createBalance({ account: "current", amount: 0, date: "2026-09-20" }, today);
    const current = repository.reconcile("current", null, parseDay("2026-09-20"), today, today);
    expect(current.since.filter((c) => c.kind === "toBuffer" || c.kind === "fromBuffer").map((c) => [c.kind, c.amount])).toEqual([
      ["toBuffer", -3600],
      ["fromBuffer", 3000],
    ]);
    // The fixed-costs account doesn't see the buffer transfer.
    expect(repository.reconcile("fixed", null, parseDay("2026-09-20"), today, today).since).toEqual([]);

    const summary = repository.potsSummary(today);
    expect(summary.pots.map((p) => [p.name, p.contributed, p.spent, p.balance, p.averageSpentPerTerm])).toEqual([
      ["Fiets", 30, 0, 30, 0],
      ["Kleding", 60, 60, 0, 20],
      // Inactive: paused, no contributions.
      ["Oud", 0, 0, 0, 0],
    ]);
    expect(summary.pots[1].perTerm).toMatchObject([
      { start: "2026-08-25", end: "2026-09-24", contributed: 20, toppedUp: 0, spent: 0, balance: 20, weeks: [] },
      { start: "2026-09-25", end: "2026-10-24", contributed: 20, toppedUp: 0, spent: 60, balance: -20, weeks: [] },
      { start: "2026-10-25", end: "2026-11-24", contributed: 20, toppedUp: 0, spent: 0, balance: 0, weeks: [] },
    ]);
    expect(summary.buffer).toEqual({
      pots: 30,
      toWithdraw: 30,
      toTransfer: 0,
      expected: 106,
      balance: { amount: 100, date: "2026-09-20", time: null },
      perTerm: 35,
    });

    // Free to spend: the buffer transfer on the 26th is a deduction, the purchases still to withdraw come back.
    repository.createBalance({ account: "current", amount: 1000, date: "2026-10-25" }, today);
    const overview = repository.overview(today);
    expect(overview.current?.toWithdraw).toBe(3000);
    expect(overview.current?.deductions.map((m) => [m.name, m.kind, m.amount])).toEqual([["Naar buffer", "buffer", 3500]]);
    expect(overview.current?.free).toBe(100000 - 3500 + 3000);

    // Rebook the withdrawal: the old one goes, a new one with the line's amount comes.
    const rebooked = repository.rebook({ keys: ["w"], booking: { buffer: { description: "Terug van buffer" } } }, today);
    expect(rebooked).toMatchObject({ amount: 30, description: "Terug van buffer", date: "2026-10-10" });
    expect(repository.listBufferWithdrawals().map((w) => w.id)).toEqual([rebooked!.id]);
    expect(repository.createBufferWithdrawal({ description: "Hand", amount: 5, date: "2026-10-20" }, today).amount).toBe(5);
    expect(() => repository.createBufferWithdrawal({ description: "x", amount: 5, date: "2026-11-01" }, today)).toThrow("future");
    expect(repository.listBufferWithdrawals({ from: "2026-10-15" }).map((w) => w.description)).toEqual(["Hand"]);
    repository.deleteBufferWithdrawal(rebooked!.id);
    expect(repository.listBookedLines().map((l) => l.key)).toEqual(["t", "jas"]);
    expect(() => repository.deleteBufferWithdrawal(rebooked!.id)).toThrow("not found");
  });

  test("config round trip keeps pots and the buffer IBAN; without pots they stay, settings PUT keeps the IBAN", () => {
    repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    repository.putSettings({
      transfers: [{ name: "Naar buffer", cycle: monthly(26), amount: "auto", account: "buffer" }],
      bufferIban: "NL91ABNA0417164300",
    });
    const kleding = repository.createPot({ name: "Kleding", amountPerTerm: 20, from: "2026-09-01" }, today);
    const fiets = repository.createPot({ name: "Fiets", amountPerTerm: 15, from: "2026-10-01" }, today);
    const jas = repository.createSpending({ description: "Fietsbel", amount: 5, potId: fiets.id }, today);

    const config = repository.getConfig();
    expect(config.settings.bufferIban).toBe("NL91ABNA0417164300");
    expect(config.pots?.map((p) => p.name)).toEqual(["Kleding", "Fiets"]);
    repository.replaceConfig(configSchema.parse(JSON.parse(JSON.stringify(config))), today);
    expect(repository.getConfig()).toEqual(config);

    repository.replaceConfig({ settings: { transfers: config.settings.transfers }, incomes: config.incomes, expenses: [] }, today);
    expect(repository.getConfig()).toEqual(config);

    repository.replaceConfig(
      {
        ...config,
        pots: [{ id: kleding.id, name: "Kleding", amountPerTerm: 25, from: "2026-09-01" }, { name: "Vakantie", amountPerTerm: 10 }],
      },
      today,
    );
    expect(repository.listPots().map((p) => [p.name, p.amounts, p.from])).toEqual([
      ["Kleding", [{ from: null, amount: 25 }], "2026-09-01"],
      ["Vakantie", [{ from: null, amount: 10 }], "2026-10-25"],
    ]);
    expect(repository.getSpending(jas.id).potId).toBeNull();
    expect(() => repository.replaceConfig({ ...config, pots: [{ id: 999, name: "x", amountPerTerm: 1 }] }, today)).toThrow(
      "pots[0].id",
    );

    repository.putSettings({ transfers: config.settings.transfers });
    expect(repository.getSettings().bufferIban).toBe("NL91ABNA0417164300");
    repository.putSettings({ transfers: config.settings.transfers, bufferIban: null });
    expect(repository.getSettings().bufferIban).toBeNull();
  });
});

describe("cash", () => {
  const line = (key: string, date: string, amount: number) => ({ key, date, amount });

  test("a bank line booked as cash becomes a withdrawal, counts as toCash; cash spendings stay off the current account", () => {
    repository.createBalance({ account: "current", amount: 100, date: "2026-10-01" }, today);
    const [withdrawal, card] = repository.book(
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
    expect(repository.listBookedLines().find((l) => l.key === "atm")?.cashMovementId).toBe(withdrawal!.id);
    const markt = repository.createSpending({ description: "Markt", amount: 7.5, date: "2026-10-07", cash: true }, today);
    repository.createSpending({ description: "Terug", amount: -1, date: "2026-10-08", cash: true }, today);
    expect(markt.cash).toBe(true);
    expect(card).toMatchObject({ cash: false });
    expect(repository.listSpendings({ cash: true }).map((s) => s.description)).toEqual(["Terug", "Markt"]);
    // Cash spendings count in the spending stats as usual.
    expect(counted(repository.listSpendings(), repository.listCategories()).map((s) => s.description)).toContain("Markt");

    const current = repository.reconcile("current", null, parseDay("2026-10-01"), today, today);
    expect(current.since.map((c) => [c.kind, c.amount])).toEqual([
      ["toCash", -2000],
      ["spending", -500],
    ]);
    expect(current.expected).toBe(10000 - 2000 - 500);

    expect(repository.cashSummary(today)).toMatchObject({ any: true, balance: 20 - 7.5 + 1 });
    repository.createCashMovement({ kind: "set", amount: 10, description: "Geteld", date: "2026-10-09" }, today);
    expect(repository.cashSummary(today).balance).toBe(10);
    // A set doesn't touch the current account.
    expect(repository.reconcile("current", null, parseDay("2026-10-01"), today, today).expected).toBe(7500);
    expect(repository.listCashMovements({ kind: "set" }).map((m) => m.description)).toEqual(["Geteld"]);
  });

  test("cash lines money in become a deposit, counts as fromCash; mixed signs are rejected", () => {
    repository.createBalance({ account: "current", amount: 100, date: "2026-10-01" }, today);
    expect(() =>
      repository.book([{ lines: [line("a", "2026-10-05", -20), line("b", "2026-10-05", 30)], cash: { description: "x" } }], today),
    ).toThrow("[0].cash: the lines must be all money out (a cash withdrawal) or all money in (a cash deposit)");
    const [withdrawal, deposit] = repository.book(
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
    expect(repository.listBookedLines().filter((l) => l.cashMovementId === deposit!.id).map((l) => l.key)).toEqual(["in1", "in2"]);
    expect(withdrawal).toMatchObject({ kind: "withdrawal", amount: 20 });

    const current = repository.reconcile("current", null, parseDay("2026-10-01"), today, today);
    expect(current.since.map((c) => [c.kind, c.amount])).toEqual([
      ["toCash", -2000],
      ["fromCash", 2000],
    ]);
    expect(current.expected).toBe(10000);
    expect(repository.cashSummary(today).balance).toBe(0);
    expect(repository.listCashMovements({ kind: "deposit" }).map((m) => m.id)).toEqual([deposit!.id]);

    const rebooked = repository.rebook({ keys: ["in1", "in2"], booking: { cash: { description: "Terug" } } }, today);
    expect(rebooked).toMatchObject({ kind: "deposit", amount: 20, description: "Terug" });
    const manual = repository.createCashMovement({ kind: "deposit", amount: 5, description: "Handmatig", date: "2026-10-07" }, today);
    expect(manual.kind).toBe("deposit");
    expect(repository.cashSummary(today).balance).toBe(-5);
  });

  test("cash booking can't mix signs; rebook and delete free the line; validation", () => {
    expect(() => repository.book([{ lines: [line("zero", "2026-10-05", 0)], cash: { description: "x" } }], today)).toThrow(
      "[0].cash: the lines must be all money out",
    );
    const [withdrawal] = repository.book([{ lines: [line("atm", "2026-10-05", -20)], cash: { description: "Pinautomaat" } }], today);
    expect(() => repository.deleteBookedLine("atm")).toThrow("cash movement");

    const rebooked = repository.rebook({ keys: ["atm"], booking: { cash: { description: "Pinnen" } } }, today);
    expect(rebooked).toMatchObject({ amount: 20, description: "Pinnen", kind: "withdrawal" });
    expect(repository.listCashMovements().map((m) => m.id)).toEqual([rebooked!.id]);
    expect(rebooked!.id).not.toBe(withdrawal!.id);

    const spent = repository.rebook({ keys: ["atm"], booking: { spending: { description: "Toch kaart", amount: 20 } } }, today);
    expect(spent).toMatchObject({ description: "Toch kaart" });
    expect(repository.listCashMovements()).toEqual([]);

    repository.deleteSpending(spent!.id);
    const [again] = repository.book([{ lines: [line("atm", "2026-10-05", -20)], cash: { description: "Pinautomaat" } }], today);
    repository.deleteCashMovement(again!.id);
    expect(repository.listBookedLines()).toEqual([]);
    expect(() => repository.deleteCashMovement(again!.id)).toThrow("not found");
    expect(() => repository.createCashMovement({ kind: "set", amount: 5, description: "x", date: "2026-11-01" }, today)).toThrow(
      "future",
    );
    expect(repository.cashSummary(today)).toEqual({ any: false, balance: 0, entries: [] });
  });

  test("cash pot spendings come off the pot but aren't to withdraw from the buffer", () => {
    repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const kleding = repository.createPot({ name: "Kleding", amountPerTerm: 20, from: "2026-09-01" }, today);
    repository.createSpending({ description: "Jas", amount: 50, date: "2026-10-05", potId: kleding.id }, today);
    repository.createSpending({ description: "Sokken", amount: 10, date: "2026-10-06", potId: kleding.id, cash: true }, today);
    const summary = repository.potsSummary(today);
    expect(summary.pots[0].spent).toBe(60);
    expect(summary.buffer.toWithdraw).toBe(50);
    repository.createBalance({ account: "current", amount: 1000, date: "2026-10-25" }, today);
    expect(repository.overview(today).current?.toWithdraw).toBe(5000);
  });
});

describe("amount timelines", () => {
  test("changing an amount from a date keeps every earlier occurrence, checkpoint expectation and contribution", () => {
    const salaris = repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const huur = repository.createExpense({ name: "Huur", amount: 150, cycle: monthly(28), account: "current" });
    const kleding = repository.createPot({ name: "Kleding", amountPerTerm: 20, from: "2026-08-01" }, today);
    repository.putSettings({ transfers: [{ name: "Vast", cycle: monthly(26), amount: 50 }] });
    repository.createBalance({ account: "current", amount: 100, date: "2026-08-01" }, today);
    const expected = () => repository.reconcile("current", null, parseDay("2026-08-01"), today, today).expected;
    const contributed = () => repository.potsSummary(today).pots[0].perTerm.map((term) => term.contributed);
    const before = { expected: expected(), contributed: contributed() };

    repository.updateIncome(salaris.id, { amount: 550, amountFrom: "2026-11-01" }, today);
    repository.updateExpense(huur.id, { amount: 175 }, today);
    repository.updatePot(kleding.id, { amountPerTerm: 30, amountFrom: "2026-11-01" }, today);
    repository.putSettings({
      transfers: [{ name: "Vast", cycle: monthly(26), amount: [{ from: null, amount: 50 }, { from: "2026-11-01", amount: 60 }] }],
    });

    expect(expected()).toBe(before.expected);
    expect(contributed()).toEqual(before.contributed);
    expect(repository.getIncome(salaris.id).amounts).toEqual([
      { from: null, amount: 500 },
      { from: "2026-11-01", amount: 550 },
    ]);
    // Without amountFrom the change starts today.
    expect(repository.getExpense(huur.id).amounts).toEqual([
      { from: null, amount: 150 },
      { from: "2026-10-25", amount: 175 },
    ]);
    expect(repository.potsSummary(parseDay("2026-11-25")).pots[0]).toMatchObject({ amountPerTerm: 30 });
    const later = repository.overview(parseDay("2026-11-30"));
    expect(later.nextIncomes[0]).toMatchObject({ amount: 55000 });
    expect(later.transfers[0]).toMatchObject({ amount: 6000 });

    // `amounts` replaces the whole timeline; a fixed transfer that never changes is stored as plain euros.
    expect(repository.updateIncome(salaris.id, { amounts: [{ from: null, amount: 600 }] }, today).amounts).toEqual([
      { from: null, amount: 600 },
    ]);
    repository.putSettings({
      transfers: [{ name: "Vast", cycle: monthly(26), amount: [{ from: null, amount: 50 }, { from: "2026-11-01", amount: 50 }] }],
    });
    expect(repository.getSettings().transfers[0].amount).toBe(50);
  });

  test("config round trip keeps timelines; plain amounts still work", () => {
    repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const telefoon = repository.createExpense({ name: "Telefoon", amount: 20, cycle: monthly(5), account: "fixed" });
    repository.updateExpense(telefoon.id, { amount: 25, amountFrom: "2027-01-01" }, today);
    const config = repository.getConfig();
    repository.replaceConfig(configSchema.parse(config), today);
    expect(repository.getConfig()).toEqual(config);
    expect(() =>
      configSchema.parse({ ...config, incomes: [{ name: "X", amount: 1, amounts: [{ from: null, amount: 1 }], cycle: monthly(1) }] }),
    ).toThrow("either");
  });
});

describe("amount timeline migration", () => {
  test("every existing item gets one entry with its current amount", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const sqlite = new Database(":memory:");
    const files = readdirSync("./drizzle").filter((file) => file.endsWith(".sql")).sort();
    const run = (file: string) =>
      readFileSync(`./drizzle/${file}`, "utf8")
        .split("--> statement-breakpoint")
        .forEach((statement) => sqlite.run(statement));
    const at = files.findIndex((file) => file.startsWith("0020_"));
    files.slice(0, at).forEach(run);
    sqlite.run(`INSERT INTO income (name, amount, cycle, created_at, updated_at) VALUES ('Salaris', 50000, '{"type":"monthly","day":25}', 0, 0)`);
    sqlite.run(
      `INSERT INTO expense (name, amount, cycle, account, from_date, created_at, updated_at) VALUES ('Telefoon', 2050, '{"type":"monthly","day":5}', 'fixed', '2026-01-01', 0, 0)`,
    );
    sqlite.run(`INSERT INTO pot (name, amount_per_term, from_date, created_at, updated_at) VALUES ('Kleding', 2000, '2026-08-01', 0, 0)`);
    files.slice(at).forEach(run);
    const amounts = (table: string) => (sqlite.query(`SELECT amounts FROM ${table}`).get() as { amounts: string }).amounts;
    expect(JSON.parse(amounts("income"))).toEqual([{ from: null, amount: 50000 }]);
    expect(JSON.parse(amounts("expense"))).toEqual([{ from: null, amount: 2050 }]);
    expect(JSON.parse(amounts("pot"))).toEqual([{ from: null, amount: 2000 }]);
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

  test("kind defaults to saving; it can change until spendings or top-ups are linked", () => {
    const kleding = repository.createPot({ name: "Kleding", amountPerTerm: 20 }, today);
    expect(kleding.kind).toBe("saving");
    const boodschappen = repository.createPot({ name: "Boodschappen", kind: "running", amountPerTerm: 200 }, today);
    expect(boodschappen.kind).toBe("running");

    expect(repository.updatePot(kleding.id, { kind: "running" }, today).kind).toBe("running");
    expect(repository.updatePot(kleding.id, { kind: "saving" }, today).kind).toBe("saving");

    repository.createSpending({ description: "Melk", amount: 2, potId: boodschappen.id }, today);
    expect(() => repository.updatePot(boodschappen.id, { kind: "saving" }, today)).toThrow(HttpError);
    expect(() => repository.updatePot(boodschappen.id, { kind: "saving" }, today)).toThrow("kind can't change");
    expect(repository.updatePot(boodschappen.id, { kind: "running", name: "Eten" }, today).name).toBe("Eten");

    repository.createPotTopUp({ potId: kleding.id, amount: 10, description: "Extra" }, today);
    expect(() => repository.updatePot(kleding.id, { kind: "running" }, today)).toThrow("1 top-ups");
  });

  test("planned vs actual: counting date, weeks with rollover and a selected termijn", () => {
    repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const uitgaan = repository.createPot(
      { name: "Uitgaan", kind: "running", amountPerTerm: 310, from: "2026-09-01" },
      today,
    );
    const feest = repository.createOuting({ name: "Feest", date: "2026-10-30" });
    const later = repository.createOuting({ name: "Festival", date: "2026-12-05" });
    // Ticket paid in the previous termijn for an outing in this one, and one for a later termijn.
    repository.createSpending(
      { description: "Ticket", amount: 40, date: "2026-10-20", potId: uitgaan.id, outingId: feest.id },
      today,
    );
    repository.createSpending(
      { description: "Ticket", amount: 35, date: "2026-10-22", potId: uitgaan.id, outingId: later.id },
      today,
    );

    const pot = repository.potsSummary(today).pots[0];
    expect(pot).toMatchObject({ spent: 75, prepaid: 35, balance: 270 });
    expect(pot.perTerm.find((t) => t.start === "2026-09-25")).toMatchObject({ spent: 0 });
    expect(pot.current).toMatchObject({ contributed: 310, spent: 40, difference: 270 });
    expect(pot.current.weeks.slice(0, 2)).toEqual([
      { start: "2026-10-25", end: "2026-10-25", budget: 10, spent: 0, difference: 10, available: 10 },
      { start: "2026-10-26", end: "2026-11-01", budget: 70, spent: 40, difference: 30, available: 40 },
    ]);
    expect(pot.selected).toEqual(pot.current);

    const next = repository.potsSummary(today, parseDay("2026-12-01")).pots[0].selected;
    expect(next).toMatchObject({ start: "2026-11-25", end: "2026-12-24", contributed: 310, spent: 35, balance: 275 });
  });

  test("running pots: no buffer transfer, nothing to withdraw, balance resets every termijn", () => {
    repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    repository.putSettings(bufferSettings);
    const kleding = repository.createPot({ name: "Kleding", amountPerTerm: 20, from: "2026-09-01" }, today);
    const boodschappen = repository.createPot(
      { name: "Boodschappen", kind: "running", amountPerTerm: 200, from: "2026-09-01" },
      today,
    );
    // Only the saving pot is moved to the buffer.
    expect(repository.transfers(today).find((t) => t.name === "Naar buffer")?.amount).toBe(2000);

    repository.createSpending({ description: "Jas", amount: 50, date: "2026-10-05", potId: kleding.id }, today);
    repository.createSpending({ description: "Supermarkt", amount: 150, date: "2026-10-20", potId: boodschappen.id }, today);
    repository.createSpending({ description: "Markt", amount: 30, date: "2026-10-25", potId: boodschappen.id }, today);

    const summary = repository.potsSummary(today);
    const running = summary.pots.find((p) => p.id === boodschappen.id)!;
    expect(running).toMatchObject({ kind: "running", contributed: 600, spent: 180, toppedUp: 0, balance: 170 });
    expect(running.current).toMatchObject({ start: "2026-10-25", end: "2026-11-24", contributed: 200, toppedUp: 0, spent: 30 });
    expect(summary.buffer).toMatchObject({ pots: 10, toWithdraw: 50, perTerm: 20 });

    repository.createBalance({ account: "current", amount: 1000, date: "2026-10-25" }, today);
    const overview = repository.overview(today);
    expect(overview.current?.toWithdraw).toBe(5000);
    expect(overview.current?.deductions.map((m) => [m.name, m.amount])).toEqual([["Naar buffer", 2000]]);
  });

  test("top-ups: crud, saving pots only, booked and rebooked, reconciled on both accounts, in the pot balance", () => {
    repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    repository.putSettings(bufferSettings);
    const kleding = repository.createPot({ name: "Kleding", amountPerTerm: 20, from: "2026-10-01" }, today);
    const boodschappen = repository.createPot({ name: "Boodschappen", kind: "running", amountPerTerm: 200 }, today);

    const hand = repository.createPotTopUp(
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
    expect(() => repository.createPotTopUp({ potId: boodschappen.id, amount: 5, description: "x" }, today)).toThrow(
      "running pot",
    );
    expect(() => repository.createPotTopUp({ potId: 999, amount: 5, description: "x" }, today)).toThrow("pot 999");
    expect(() =>
      repository.createPotTopUp({ potId: kleding.id, amount: 5, description: "x", date: "2026-11-01" }, today),
    ).toThrow("future");
    expect(repository.updatePotTopUp(hand.id, { amount: 25, time: "10:00" }, today)).toMatchObject({ amount: 25, time: "10:00" });
    expect(() => repository.updatePotTopUp(hand.id, { potId: boodschappen.id }, today)).toThrow("running pot");

    const [booked] = repository.book(
      [{ lines: [line("t1", "2026-10-10", -40)], potTopUp: { potId: kleding.id, description: "Bijstorten" } }],
      today,
    );
    expect(booked).toMatchObject({ potId: kleding.id, amount: 40, date: "2026-10-10" });
    expect(repository.listBookedLines()[0].potTopUpId).toBe(booked!.id);
    expect(() =>
      repository.book([{ lines: [line("t2", "2026-10-11", 5)], potTopUp: { potId: kleding.id, description: "x" } }], today),
    ).toThrow("[0].potTopUp.amount");
    expect(() =>
      repository.book(
        [{ lines: [line("t3", "2026-10-11", -5)], potTopUp: { potId: boodschappen.id, description: "x" } }],
        today,
      ),
    ).toThrow("[0].potTopUp.potId");
    expect(() => repository.deleteBookedLine("t1")).toThrow("pot top-up");
    expect(repository.listPotTopUps({ potId: kleding.id }).map((t) => t.amount)).toEqual([40, 25]);
    expect(repository.listPotTopUps({ from: "2026-10-05" }).map((t) => t.amount)).toEqual([40]);

    repository.createBalance({ account: "buffer", amount: 0, date: "2026-10-01" }, today);
    repository.createBalance({ account: "current", amount: 0, date: "2026-10-01" }, today);
    const buffer = repository.reconcile("buffer", null, parseDay("2026-10-01"), today, today);
    expect(buffer.since.filter((c) => c.kind === "potTopUp").map((c) => [c.name, c.amount])).toEqual([
      ["Kleding: Verjaardagsgeld", 2500],
      ["Kleding: Bijstorten", 4000],
    ]);
    const current = repository.reconcile("current", null, parseDay("2026-10-01"), today, today);
    expect(current.since.filter((c) => c.kind === "toPot").map((c) => c.amount)).toEqual([-2500, -4000]);

    const pot = repository.potsSummary(today).pots.find((p) => p.id === kleding.id)!;
    expect(pot).toMatchObject({ contributed: 40, toppedUp: 65, balance: 105 });
    expect(pot.perTerm.map((t) => t.toppedUp)).toEqual([65, 0]);
    expect(repository.potsSummary(today).buffer.pots).toBe(105);

    const rebooked = repository.rebook(
      { keys: ["t1"], booking: { potTopUp: { potId: kleding.id, description: "Opnieuw" } } },
      today,
    );
    expect(repository.listPotTopUps().map((t) => t.id)).toEqual([rebooked!.id, hand.id]);
    expect(() => repository.deletePot(kleding.id)).toThrow("has top-ups");
    const config = repository.getConfig();
    expect(() => repository.replaceConfig({ ...config, pots: [] }, today)).toThrow("has top-ups");

    repository.deletePotTopUp(rebooked!.id);
    expect(repository.listBookedLines()).toEqual([]);
    expect(() => repository.deletePotTopUp(rebooked!.id)).toThrow("not found");
    repository.deletePotTopUp(hand.id);
    repository.deletePot(kleding.id);
  });

  test("config: kind kept when omitted for an existing pot, saving for a new one; a change with spendings is a 409", () => {
    const boodschappen = repository.createPot({ name: "Boodschappen", kind: "running", amountPerTerm: 200 }, today);
    repository.createSpending({ description: "Melk", amount: 2, potId: boodschappen.id }, today);
    const config = repository.getConfig();
    repository.replaceConfig(
      { ...config, pots: [{ id: boodschappen.id, name: "Boodschappen", amountPerTerm: 200 }, { name: "Fiets", amountPerTerm: 10 }] },
      today,
    );
    expect(repository.listPots().map((p) => [p.name, p.kind])).toEqual([
      ["Boodschappen", "running"],
      ["Fiets", "saving"],
    ]);
    expect(() =>
      repository.replaceConfig(
        { ...config, pots: [{ id: boodschappen.id, name: "Boodschappen", kind: "saving", amountPerTerm: 200 }] },
        today,
      ),
    ).toThrow("pots[0].kind");
  });

  test("potsFrom: kept when omitted on PUT; withoutPot lists pot-less spendings paid from it", () => {
    repository.putSettings({ ...bufferSettings, potsFrom: "2026-10-01" });
    expect(repository.getSettings().potsFrom).toBe("2026-10-01");
    repository.putSettings(bufferSettings);
    expect(repository.getSettings().potsFrom).toBe("2026-10-01");
    expect(repository.getConfig().settings.potsFrom).toBe("2026-10-01");

    const kleding = repository.createPot({ name: "Kleding", amountPerTerm: 20 }, today);
    repository.createSpending({ description: "Oud", amount: 1, date: "2026-09-30" }, today);
    repository.createSpending({ description: "Snack", amount: 2, date: "2026-10-01" }, today);
    repository.createSpending({ description: "Jas", amount: 50, date: "2026-10-02", potId: kleding.id }, today);
    expect(repository.listSpendings({ withoutPot: true }).map((s) => s.description)).toEqual(["Snack"]);
    expect(repository.listSpendings({ withoutPot: false })).toHaveLength(3);

    repository.putSettings({ ...bufferSettings, potsFrom: null });
    expect(repository.listSpendings({ withoutPot: true })).toEqual([]);
  });
});

describe("pot model migration", () => {
  test("existing pots become saving pots, potsFrom starts empty", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const sqlite = new Database(":memory:");
    const files = readdirSync("./drizzle").filter((file) => file.endsWith(".sql")).sort();
    const run = (file: string) =>
      readFileSync(`./drizzle/${file}`, "utf8")
        .split("--> statement-breakpoint")
        .forEach((statement) => sqlite.run(statement));
    const at = files.findIndex((file) => file.startsWith("0022_"));
    files.slice(0, at).forEach(run);
    sqlite.run(
      `INSERT INTO pot (name, amounts, from_date, created_at, updated_at) VALUES ('Kleding', '[{"from":null,"amount":2000}]', '2026-08-01', 0, 0)`,
    );
    sqlite.run(`INSERT INTO settings (id, transfers, updated_at) VALUES (1, '[]', 0)`);
    files.slice(at).forEach(run);
    expect(sqlite.query("SELECT kind FROM pot").get()).toEqual({ kind: "saving" });
    expect(sqlite.query("SELECT pots_from FROM settings").get()).toEqual({ pots_from: null });
  });
});

describe("listBookedLines per item", () => {
  test("filters by spending, income, expense (payment and refund) and transfer name", () => {
    const salary = repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const phone = repository.createExpense({ name: "Telefoon", amount: 20, cycle: monthly(10), account: "current" });
    repository.putSettings({ transfers: [{ name: "Naar vaste lasten", cycle: monthly(26), amount: 20 }] });
    const line = (key: string, date: string, amount: number) => ({ lines: [{ key, date, amount }] });
    const [spending] = repository.book(
      [
        { ...line("s", "2026-10-11", -6), spending: { description: "Koffie", amount: 6 } },
        { ...line("i", "2026-10-25", 500), plan: { kind: "income", incomeId: salary.id, date: "2026-10-25" } },
        { ...line("e", "2026-10-10", -20), plan: { kind: "expense", expenseId: phone.id, date: "2026-10-10" } },
        { ...line("r", "2026-10-09", 20), plan: { kind: "refund", expenseId: phone.id, date: "2026-10-09" } },
        { ...line("t", "2026-09-26", -20), plan: { kind: "transfer", transfer: "Naar vaste lasten", date: "2026-09-26" } },
      ],
      today,
    );
    const keys = (filter: Parameters<Repository["listBookedLines"]>[0]) =>
      repository.listBookedLines(filter).map((l) => l.key);
    expect(keys({ spendingId: spending!.id })).toEqual(["s"]);
    expect(keys({ incomeId: salary.id })).toEqual(["i"]);
    expect(keys({ expenseId: phone.id })).toEqual(["r", "e"]);
    expect(keys({ transfer: "Naar vaste lasten" })).toEqual(["t"]);
    expect(keys({ incomeId: salary.id + 100 })).toEqual([]);
  });
});

describe("trends and bulk assign", () => {
  const setup = () => {
    repository.createIncome({ name: "Salaris", amount: 500, cycle: monthly(25), main: true });
    const boodschappen = repository.createPot({ name: "Boodschappen", kind: "running", amountPerTerm: 100, from: "2026-10-25" }, today);
    const vakantie = repository.createPot({ name: "Vakantie", kind: "saving", amountPerTerm: 50, from: "2026-10-25" }, today);
    const eten = repository.createCategory({ name: "Testeten" });
    return { boodschappen, vakantie, eten };
  };

  test("bulk assign previews, then assigns only pot-less matches; old ones are history, not money", () => {
    const { boodschappen, vakantie, eten } = setup();
    const old = [
      repository.createSpending({ description: "Supermarkt", amount: 40, date: "2026-08-30", categoryId: eten.id }, today),
      repository.createSpending({ description: "Supermarkt", amount: 60, date: "2026-09-30", categoryId: eten.id }, today),
    ];
    repository.createSpending({ description: "Hotel", amount: 300, date: "2026-09-10", potId: vakantie.id, categoryId: eten.id }, today);
    repository.createSpending({ description: "Bioscoop", amount: 12, date: "2026-09-12" }, today);

    const preview = repository.assignPot({ potId: boodschappen.id, categoryId: eten.id, apply: false });
    expect(preview).toMatchObject({ applied: false, count: 2, total: 100 });
    expect(preview.spendings.map((s) => s.id)).toEqual([old[1].id, old[0].id]);
    expect(repository.listSpendings({ potId: boodschappen.id })).toEqual([]);

    expect(repository.assignPot({ potId: boodschappen.id, categoryId: eten.id, from: "2026-09-01", apply: true })).toMatchObject({
      applied: true,
      count: 1,
    });
    expect(repository.listSpendings({ potId: boodschappen.id }).map((s) => s.id)).toEqual([old[1].id]);
    expect(repository.getSpending(old[0].id).potId).toBeNull();

    // The hotel was paid before Vakantie's start: history, so its balance and the buffer stay untouched.
    const summary = repository.potsSummary(today);
    expect(summary.pots.find((p) => p.id === vakantie.id)).toMatchObject({ spent: 0, balance: 50 });
    expect(summary.buffer.toWithdraw).toBe(0);
    expect(summary.pots.find((p) => p.id === boodschappen.id)?.balance).toBe(100);

    expect(() => repository.assignPot({ potId: 999, from: "2026-01-01", apply: false })).toThrow("does not exist");
    expect(() => repository.assignPot({ potId: boodschappen.id, outingId: 999, apply: false })).toThrow("does not exist");
  });

  test("trends: per pot with history and an estimate from the next termijn, total and daily", () => {
    const { boodschappen, vakantie } = setup();
    repository.createSpending({ description: "Supermarkt", amount: 40, date: "2026-08-25", potId: boodschappen.id }, today);
    repository.createSpending({ description: "Supermarkt", amount: 60.5, date: "2026-09-25", potId: boodschappen.id }, today);
    repository.createSpending({ description: "Supermarkt", amount: 30, date: "2026-10-25", potId: boodschappen.id }, today);
    repository.createSpending({ description: "Hotel", amount: 300, date: "2026-10-25", potId: vakantie.id }, today);
    repository.createSpending({ description: "Later", amount: 99, date: "2026-11-01" }, today);

    const trends = repository.trends(today);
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

    expect(repository.trends(today, { date: "2026-10-01", terms: 1 }).total.term).toMatchObject({
      start: "2026-09-25",
      soFar: 60.5,
      average: 40,
    });
  });

  test("leftover: free to spend minus what running pots still hold; spendings after the checkpoint stay held", () => {
    const { boodschappen } = setup();
    repository.createBalance({ account: "current", amount: 300, date: "2026-10-25", time: "12:00" }, today);
    repository.createSpending({ description: "Supermarkt", amount: 30, date: "2026-10-25", time: "10:00", potId: boodschappen.id }, today);
    repository.createSpending({ description: "Supermarkt", amount: 20, date: "2026-10-25", time: "15:00", potId: boodschappen.id }, today);

    const current = repository.overview(today).current!;
    expect(current.reserves).toEqual([{ potId: boodschappen.id, amount: 7000 }]);
    expect(current.leftover).toBe(current.free - 7000);
  });

  describe("debts", () => {
    const owe = (potId: number | null, amount = 13) => repository.createDebt({ description: "2 bier", amount, date: "2026-10-25", creditor: "Sam", potId }, today);
    const state = (day = today) => {
      const { current } = repository.overview(day);
      return { free: current!.free, leftover: current!.leftover, owed: current!.owed.map((d) => d.debtId) };
    };

    test("open: off free to spend and its running pot, not off Over or the spending totals", () => {
      const { boodschappen } = setup();
      repository.createBalance({ account: "current", amount: 300, date: "2026-10-25", time: "12:00" }, today);
      const before = state();
      const total = repository.trends(today).total.term.soFar;
      const debt = owe(boodschappen.id);
      expect(debt).toMatchObject({ amount: 13, creditor: "Sam", spendingId: null });
      expect(state()).toEqual({ free: before.free - 1300, leftover: before.leftover, owed: [debt.id] });
      expect(repository.potsSummary(today).pots.find((p) => p.id === boodschappen.id)!.current).toMatchObject({ spent: 13, balance: 87 });
      expect(repository.trends(today).total.term.soFar).toBe(total);
      expect(repository.listSpendings()).toEqual([]);
    });

    test("without a pot it comes off Over", () => {
      setup();
      repository.createBalance({ account: "current", amount: 300, date: "2026-10-25" }, today);
      const before = state();
      owe(null);
      expect(state()).toMatchObject({ free: before.free - 1300, leftover: before.leftover - 1300 });
    });

    test("saving pot: off the pot, not off free to spend or the buffer account", () => {
      const { vakantie } = setup();
      repository.createBalance({ account: "current", amount: 300, date: "2026-10-25" }, today);
      const before = state();
      const summary = repository.potsSummary(today);
      owe(vakantie.id);
      expect(state()).toEqual(before);
      const after = repository.potsSummary(today);
      const balance = (s: typeof summary) => s.pots.find((p) => p.id === vakantie.id)!.balance;
      expect(balance(after)).toBeCloseTo(balance(summary) - 13);
      expect(after.buffer).toEqual(summary.buffer);
    });

    test("paid by a booked line: free to spend stays the same until and after the balance has the payment", () => {
      const { boodschappen } = setup();
      repository.createBalance({ account: "current", amount: 300, date: "2026-10-25", time: "12:00" }, today);
      const a = owe(boodschappen.id, 4.5);
      const b = owe(boodschappen.id, 8.5);
      const open = state();
      const lines = [{ key: "tikkie", date: "2026-10-25", amount: -13 }];
      const spending = { description: "Tikkie", amount: 13, date: "2026-10-25", time: "15:00", potId: boodschappen.id };
      const [paid] = repository.book([{ lines, spending: { ...spending, debtIds: [a.id, b.id] } }], today);
      expect(repository.listDebts({ spendingId: paid!.id })).toHaveLength(2);
      expect(repository.listDebts({ open: true })).toEqual([]);
      expect(repository.potsSummary(today).pots.find((p) => p.id === boodschappen.id)!.current.spent).toBe(13);
      expect(state()).toEqual(open);

      repository.createBalance({ account: "current", amount: 287, date: "2026-10-25", time: "18:00" }, today);
      expect(state()).toEqual({ ...open, owed: [] });

      expect(() => repository.createSpending({ ...spending, debtIds: [a.id] }, today)).toThrow("already settled");
      expect(repository.listSpendings()).toHaveLength(1);

      repository.rebook({ keys: ["tikkie"], booking: { spending } }, today);
      expect(repository.listDebts({ open: true })).toHaveLength(2);
    });

    test("paid with cash: gone right away; deleting the spending opens it again", () => {
      setup();
      repository.createBalance({ account: "current", amount: 300, date: "2026-10-25", time: "12:00" }, today);
      const before = state();
      const debt = owe(null);
      const paid = repository.createSpending({ description: "Contant", amount: 13, time: "15:00", cash: true, debtIds: [debt.id] }, today);
      expect(state()).toEqual(before);
      repository.deleteSpending(paid.id);
      expect(repository.getDebt(debt.id).spendingId).toBeNull();
    });

    test("references and dates are checked, deleted items unlinked", () => {
      const { boodschappen } = setup();
      expect(() => repository.createDebt({ description: "x", amount: 1, date: "2026-10-26" }, today)).toThrow("future");
      expect(() => repository.createDebt({ description: "x", amount: 1, potId: 99 }, today)).toThrow("pot 99");
      const debt = owe(boodschappen.id);
      expect(() => repository.updateDebt(debt.id, { spendingId: 99 }, today)).toThrow("spending 99");
      expect(() => repository.createSpending({ description: "x", amount: 1, debtIds: [99] }, today)).toThrow("debt 99");
      expect(repository.listSpendings()).toEqual([]);
      repository.deletePot(boodschappen.id);
      expect(repository.getDebt(debt.id).potId).toBeNull();
      expect(repository.updateDebt(debt.id, { amount: 5.5 }, today).amount).toBe(5.5);
      repository.deleteDebt(debt.id);
      expect(repository.listDebts()).toEqual([]);
    });
  });

  test("a pot raised after the buffer transfer: to transfer, not left over, until booked", () => {
    const { vakantie } = setup();
    const day = parseDay("2026-10-27");
    const transfer = (key: string, date: string, amount: number) => ({
      lines: [{ key, date, amount }],
      plan: { kind: "transfer" as const, transfer: "Buffer", date: "2026-10-26" },
    });
    repository.putSettings({ transfers: [{ name: "Buffer", cycle: monthly(26), amount: "auto", account: "buffer" }] });
    repository.createBalance({ account: "buffer", amount: 0, date: "2026-10-24" }, day);
    // The transfer is still planned: nothing missing.
    expect(repository.potsSummary(today).buffer.toTransfer).toBe(0);

    repository.book([transfer("a", "2026-10-26", -50)], day);
    repository.createBalance({ account: "current", amount: 400, date: "2026-10-27", time: "06:00" }, day);
    expect(repository.potsSummary(day).buffer.toTransfer).toBe(0);

    repository.updatePot(vakantie.id, { amounts: [{ from: null, amount: 80 }] }, day);
    const before = repository.overview(day).current!;
    expect(repository.potsSummary(day).buffer.toTransfer).toBe(30);
    expect(before.toBuffer).toBe(3000);
    expect(before.leftover).toBe(before.free - 10000 - 3000);

    // Moved after the checkpoint: done, but that money is still in the current balance.
    repository.book([transfer("b", "2026-10-28", -30)], day + 1);
    expect(repository.potsSummary(day + 1).buffer.toTransfer).toBe(0);
    expect(repository.overview(day + 1).current!.leftover).toBe(before.leftover);
  });

  test("an income transfer: what the booked lines show as not moved yet", () => {
    setup();
    const toeslag = repository.createIncome({ name: "Toeslag", amount: 100, cycle: monthly(20) });
    repository.putSettings({ transfers: [{ name: "Na toeslag", cycle: monthly(21), amount: { income: toeslag.id } }] });
    const move = (key: string, date: string, amount: number) => ({
      lines: [{ key, date, amount }],
      plan: { kind: "transfer" as const, transfer: "Na toeslag", date: "2026-10-21" },
    });
    // The real payment counts, not the planned 100.
    repository.book([{ lines: [{ key: "in", date: "2026-10-20", amount: 110 }], plan: { kind: "income", incomeId: toeslag.id, date: "2026-10-20" } }], today);
    expect(repository.incomeTransferShortages(today)).toEqual([]);
    repository.book([move("a", "2026-10-21", -90)], today);
    expect(repository.incomeTransferShortages(today)).toEqual([]);
    insertSkipped("later", "2026-10-22", -100);
    expect(repository.incomeTransferShortages(today)).toMatchObject([{ name: "Na toeslag", received: 11000, moved: 9000, missing: 2000 }]);
    repository.createBalance({ account: "current", amount: 400, date: "2026-10-25" }, today);
    expect(repository.overview(today).current!.toFixed).toBe(2000);
    repository.book([move("b", "2026-10-23", -20)], today);
    expect(repository.incomeTransferShortages(today)).toEqual([]);
  });

  test("leftover to save: this termijn's own part stays, pot-less spendings and extra money count", () => {
    setup();
    repository.createSpending({ description: "Kabel", amount: 4, date: "2026-10-25" }, today);
    repository.createSpending({ description: "Contant", amount: 7, date: "2026-10-25", cash: true }, today);
    repository.createSpending({ description: "Vorige termijn", amount: 9, date: "2026-10-24" }, today);
    repository.createOneOffIncome({ description: "Fiets verkocht", amount: 20, date: "2026-10-25" }, today);
    expect(repository.leftoverToSave(today, 5000, 1000)).toBe(0);
    repository.createBalance({ account: "current", amount: 400, date: "2026-10-25" }, today);
    expect(repository.leftoverToSave(today, 5000, 1000)).toBe(5000 - (1000 + 2000 - 400));
  });

  test("settings: the leftover savings account must exist and is cleared when the account goes", () => {
    const transfers = repository.getSettings().transfers;
    expect(() => repository.putSettings({ transfers, leftoverAccountId: 99 })).toThrow("savings account 99 does not exist");
    const account = repository.createSavingsAccount({ name: "Spaar" }, today);
    repository.putSettings({ transfers, leftoverAccountId: account.id });
    expect(repository.getSettings().leftoverAccountId).toBe(account.id);
    repository.putSettings({ transfers });
    expect(repository.getSettings().leftoverAccountId).toBe(account.id);
    repository.deleteSavingsAccount(account.id);
    expect(repository.getSettings().leftoverAccountId).toBeNull();
  });
});
