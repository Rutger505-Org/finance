import type {
  Account,
  BalanceAccount,
  CounterpartyHandling,
  Cycle,
  PlanLinkKind,
  PotKind,
  SavingsWithdrawal,
  Settings,
} from "@/lib/finance/schemas";
import { boolean, index, integer, json, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/** Amounts are cents. Cycles are JSON (`json`, not `jsonb`: keeps the key order the API returns), validated by `cycleSchema` on the way in. */

/** Amount timeline in cents: `from` YYYY-MM-DD, null on the first entry only (see `amountsSchema`). */
export type StoredAmounts = { from: string | null; amount: number }[];
const amounts = () => json("amounts").$type<StoredAmounts>().notNull();

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true })
    .$defaultFn(() => new Date())
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .$defaultFn(() => new Date())
    .$onUpdate(() => new Date())
    .notNull(),
};

/**
 * A situation to compare (e.g. after a move). Exactly one is real: the overview and transfers use it.
 * Incomes and expenses list the scenarios they belong to, or null for all.
 */
export const scenario = pgTable("scenario", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  name: text("name").notNull().unique(),
  real: boolean("real").notNull().default(false),
  /** YYYY-MM-DD from which it applies (e.g. a move); null = now. Savings are spread from then on. */
  startDate: text("start_date"),
  ...timestamps,
});

/** Null: in every scenario. */
const scenarioIds = () => json("scenario_ids").$type<number[] | null>();

export const income = pgTable("income", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  name: text("name").notNull(),
  amounts: amounts(),
  cycle: json("cycle").$type<Cycle>().notNull(),
  main: boolean("main").notNull().default(false),
  active: boolean("active").notNull().default(true),
  scenarioIds: scenarioIds(),
  note: text("note"),
  ...timestamps,
});

export const expense = pgTable("expense", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  name: text("name").notNull(),
  amounts: amounts(),
  cycle: json("cycle").$type<Cycle>().notNull(),
  account: text("account").$type<Account>().notNull(),
  /** YYYY-MM-DD, inclusive; null = unbounded. Planned movements on days outside are left out. */
  from: text("from_date"),
  until: text("until_date"),
  active: boolean("active").notNull().default(true),
  scenarioIds: scenarioIds(),
  note: text("note"),
  ...timestamps,
});

/** A savings account. Its balance is its latest checkpoint in `balance`. */
export const savingsAccount = pgTable("savings_account", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  name: text("name").notNull(),
  /** Uppercase without spaces; unique when set. */
  iban: text("iban").unique(),
  /** YYYY-MM, last month it has to last; what's free is spread until then. Null: not spread (a buffer). */
  until: text("until"),
  /** Planned payments from it, amounts in euros as in `savingsWithdrawal`. */
  withdrawals: json("withdrawals").$type<SavingsWithdrawal[]>().notNull(),
  /** Scenarios whose monthly budget its spread counts in; null for all. */
  scenarioIds: scenarioIds(),
  note: text("note"),
  ...timestamps,
});

/**
 * Real money moved between a savings account and the current account (the only account it can move to or from).
 * Positive `amount`: savings → current; negative: current → savings.
 */
export const savingsTransfer = pgTable(
  "savings_transfer",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    savingsAccountId: integer("savings_account_id")
      .notNull()
      .references(() => savingsAccount.id, { onDelete: "cascade" }),
    /** YYYY-MM-DD */
    date: text("date").notNull(),
    /** HH:MM, as `spending.time`. */
    time: text("time"),
    amount: integer("amount").notNull(),
    description: text("description").notNull(),
    note: text("note"),
    ...timestamps,
  },
  (table) => [
    index("savings_transfer_account_date_idx").on(table.savingsAccountId, table.date),
    index("savings_transfer_date_idx").on(table.date),
  ],
);

/**
 * A pot. Every termijn from `from` on it gets the amount of `amounts` valid on the termijn's first day; spendings
 * with its `potId` come off it. `saving`: a virtual part of the buffer account, its balance carries over and its
 * spendings come back from the buffer. `running`: a budget per termijn paid from the current account, resets every
 * termijn.
 */
export const pot = pgTable("pot", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  name: text("name").notNull(),
  kind: text("kind").$type<PotKind>().notNull().default("saving"),
  amounts: amounts(),
  /** YYYY-MM-DD: the termijn containing it is the first to contribute. */
  from: text("from_date").notNull(),
  /** YYYY-MM-DD: the termijn containing it is the last to contribute; null = no end. */
  until: text("until_date"),
  active: boolean("active").notNull().default(true),
  scenarioIds: scenarioIds(),
  note: text("note"),
  ...timestamps,
});

/** Real money moved from the current account to the buffer account for a saving pot, outside the plan. Always positive. */
export const potTopUp = pgTable(
  "pot_top_up",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    /** A pot with top-ups can't be deleted (they are real money on the buffer account). */
    potId: integer("pot_id")
      .notNull()
      .references(() => pot.id),
    /** YYYY-MM-DD */
    date: text("date").notNull(),
    /** HH:MM, as `spending.time`. */
    time: text("time"),
    amount: integer("amount").notNull(),
    description: text("description").notNull(),
    note: text("note"),
    ...timestamps,
  },
  (table) => [index("pot_top_up_pot_idx").on(table.potId), index("pot_top_up_date_idx").on(table.date)],
);

/** Real money moved from the buffer account back to the current account. Always positive. Not per pot. */
export const bufferWithdrawal = pgTable(
  "buffer_withdrawal",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    /** YYYY-MM-DD */
    date: text("date").notNull(),
    /** HH:MM, as `spending.time`. */
    time: text("time"),
    amount: integer("amount").notNull(),
    description: text("description").notNull(),
    note: text("note"),
    ...timestamps,
  },
  (table) => [index("buffer_withdrawal_date_idx").on(table.date)],
);

/**
 * Cash (contant). `withdrawal`: money from the current account into cash (ATM, or cash received for something paid
 * by card), always positive, counts on the current account. `deposit`: cash put back on the current account,
 * always positive, counts on the current account. `set`: a manual correction, the absolute amount of cash at
 * `date`/`time` (>= 0); doesn't touch the current account.
 */
export const cashMovement = pgTable(
  "cash_movement",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    /** YYYY-MM-DD */
    date: text("date").notNull(),
    /** HH:MM, as `spending.time`. */
    time: text("time"),
    amount: integer("amount").notNull(),
    kind: text("kind").$type<"withdrawal" | "deposit" | "set">().notNull(),
    description: text("description").notNull(),
    note: text("note"),
    ...timestamps,
  },
  (table) => [index("cash_movement_date_idx").on(table.date)],
);

/** A checkpoint: the real balance of an account at the end of `date`, or at `time` that day. */
export const balance = pgTable(
  "balance",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    account: text("account").$type<BalanceAccount>().notNull(),
    /** Set iff account is "savings". */
    savingsAccountId: integer("savings_account_id").references(() => savingsAccount.id, { onDelete: "cascade" }),
    /** YYYY-MM-DD */
    date: text("date").notNull(),
    /** HH:MM; spendings with a later time that day come after it. Null: end of the day. */
    time: text("time"),
    amount: integer("amount").notNull(),
    createdAt: timestamps.createdAt,
  },
  (table) => [index("balance_account_date_idx").on(table.account, table.date)],
);

/** A single row (id 1). */
export const settings = pgTable("settings", {
  id: integer("id").primaryKey(),
  /** Amounts in euros, as in `settingsSchema`. */
  transfers: json("transfers").$type<Settings["transfers"]>().notNull(),
  /** Uppercase without spaces. */
  bufferIban: text("buffer_iban"),
  /** YYYY-MM-DD: from this date every spending should have a pot; null = no warnings. */
  potsFrom: text("pots_from"),
  /** Savings account that "Over" (money on the current account without a destination) goes to; null = not chosen. */
  leftoverAccountId: integer("leftover_account_id").references(() => savingsAccount.id, { onDelete: "set null" }),
  updatedAt: timestamps.updatedAt,
});

/** What a spending was on (Drinken, Eten, ...). */
export const category = pgTable("category", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  name: text("name").notNull().unique(),
  /** Its spendings don't count in spending insights and totals; balances keep them. */
  excluded: boolean("excluded").notNull().default(false),
  ...timestamps,
});

/** What a spending was for: a party or night out. Spendings on other days can belong to it (the ticket). */
export const outing = pgTable("outing", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  name: text("name").notNull(),
  /** YYYY-MM-DD, the day it happens (the first day of a multi-day one). */
  date: text("date"),
  /** YYYY-MM-DD, inclusive last day of a multi-day outing (a trip); null = a single day. Always after `date`. */
  endDate: text("end_date"),
  note: text("note"),
  ...timestamps,
});

/** A known bank counterparty: what Rocky knows about who is behind a statement line. */
export const counterparty = pgTable("counterparty", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  /** Real name ("Concertzaal"), not the card terminal name. */
  name: text("name").notNull(),
  categoryId: integer("category_id").references(() => category.id, { onDelete: "set null" }),
  /** What its statement lines usually are, see `CounterpartyHandling`. */
  handling: text("handling").$type<CounterpartyHandling>().notNull().default("ask"),
  note: text("note"),
  ...timestamps,
});

/** How a statement line is recognised: an IBAN, or a case-insensitive part of the name on the line. */
export const counterpartyAlias = pgTable(
  "counterparty_alias",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    counterpartyId: integer("counterparty_id")
      .notNull()
      .references(() => counterparty.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"iban" | "name">().notNull(),
    /** IBAN uppercase without spaces; name lowercase. */
    value: text("value").notNull(),
  },
  (table) => [
    uniqueIndex("counterparty_alias_kind_value_unique").on(table.kind, table.value),
    index("counterparty_alias_counterparty_idx").on(table.counterpartyId),
  ],
);

/** A one-off spending from the current account. Negative = money back (Tikkie). */
export const spending = pgTable(
  "spending",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    /** YYYY-MM-DD */
    date: text("date").notNull(),
    /** HH:MM payment time, null when unknown (iDEAL/SEPA lines without one, manual entries). */
    time: text("time"),
    amount: integer("amount").notNull(),
    description: text("description").notNull(),
    categoryId: integer("category_id").references(() => category.id, { onDelete: "set null" }),
    outingId: integer("outing_id").references(() => outing.id, { onDelete: "set null" }),
    counterpartyId: integer("counterparty_id").references(() => counterparty.id, { onDelete: "set null" }),
    /** Paid for from this pot: comes off the pot, doesn't count in spending insights or free to spend. */
    potId: integer("pot_id").references(() => pot.id, { onDelete: "set null" }),
    /** Paid with cash: comes off the cash balance, not the current account. */
    cash: boolean("cash").notNull().default(false),
    note: text("note"),
    ...timestamps,
  },
  (table) => [
    index("spending_date_idx").on(table.date),
    index("spending_outing_idx").on(table.outingId),
    index("spending_pot_idx").on(table.potId),
  ],
);

/** Money in that isn't a regular income or a refund: something sold second-hand, a contribution from family. */
export const oneOffIncome = pgTable(
  "one_off_income",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    /** YYYY-MM-DD */
    date: text("date").notNull(),
    /** HH:MM, as `spending.time`. */
    time: text("time"),
    /** Always positive. */
    amount: integer("amount").notNull(),
    description: text("description").notNull(),
    counterpartyId: integer("counterparty_id").references(() => counterparty.id, { onDelete: "set null" }),
    note: text("note"),
    ...timestamps,
  },
  (table) => [index("one_off_income_date_idx").on(table.date)],
);

/**
 * A statement line that has been booked: as (part of) a spending, one-off income, savings transfer, buffer
 * withdrawal, cash movement or pot top-up, linked to a
 * plan occurrence, or skipped (old data only). Exactly one of those per line. Lines themselves aren't stored.
 */
/** Money owed to someone who advanced it, without a bank line yet. Settled once `spendingId` is set. */
export const debt = pgTable(
  "debt",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    /** YYYY-MM-DD: when it was spent. */
    date: text("date").notNull(),
    amount: integer("amount").notNull(),
    description: text("description").notNull(),
    /** Who advanced it. */
    creditor: text("creditor"),
    categoryId: integer("category_id").references(() => category.id, { onDelete: "set null" }),
    outingId: integer("outing_id").references(() => outing.id, { onDelete: "set null" }),
    potId: integer("pot_id").references(() => pot.id, { onDelete: "set null" }),
    /** The spending that paid it back; null = still open. */
    spendingId: integer("spending_id").references(() => spending.id, { onDelete: "set null" }),
    note: text("note"),
    ...timestamps,
  },
  (table) => [index("debt_spending_idx").on(table.spendingId)],
);

export const bookedLine = pgTable(
  "booked_line",
  {
    /** Identifies the line across overlapping exports: account|date|balance before|balance after|description. */
    key: text("key").primaryKey(),
    /** Booking date, YYYY-MM-DD. */
    date: text("date").notNull(),
    /** Bank sign: negative is money out. */
    amount: integer("amount").notNull(),
    spendingId: integer("spending_id").references(() => spending.id, {
      onDelete: "cascade",
    }),
    oneOffIncomeId: integer("one_off_income_id").references(
      () => oneOffIncome.id,
      { onDelete: "cascade" },
    ),
    savingsTransferId: integer("savings_transfer_id").references(
      () => savingsTransfer.id,
      { onDelete: "cascade" },
    ),
    bufferWithdrawalId: integer("buffer_withdrawal_id").references(() => bufferWithdrawal.id, {
      onDelete: "cascade",
    }),
    cashMovementId: integer("cash_movement_id").references(() => cashMovement.id, { onDelete: "cascade" }),
    potTopUpId: integer("pot_top_up_id").references(() => potTopUp.id, { onDelete: "cascade" }),
    /**
     * Linked to a plan occurrence (see `planLink`): `planIncomeId` for income, `planExpenseId` for expense and
     * refund, `planTransfer` (name in settings) for transfer, each with `planDate`; fixed has none of them.
     */
    planKind: text("plan_kind").$type<PlanLinkKind>(),
    planIncomeId: integer("plan_income_id"),
    planExpenseId: integer("plan_expense_id"),
    planTransfer: text("plan_transfer"),
    /** YYYY-MM-DD: the planned day of the occurrence (refund: the planned refund day). */
    planDate: text("plan_date"),
    /** Old bookings only: why it was neither. New bookings can't skip. */
    skipReason: text("skip_reason"),
    createdAt: timestamps.createdAt,
  },
  (table) => [
    index("booked_line_date_idx").on(table.date),
    index("booked_line_spending_idx").on(table.spendingId),
    index("booked_line_one_off_income_idx").on(table.oneOffIncomeId),
    index("booked_line_savings_transfer_idx").on(table.savingsTransferId),
    index("booked_line_buffer_withdrawal_idx").on(table.bufferWithdrawalId),
    index("booked_line_cash_movement_idx").on(table.cashMovementId),
    index("booked_line_pot_top_up_idx").on(table.potTopUpId),
    index("booked_line_plan_idx").on(table.planKind),
  ],
);
