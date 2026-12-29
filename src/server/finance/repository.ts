import { amountAt, changeFrom, constantAmount, parseAmounts, type Amounts } from "@/lib/finance/amounts";
import { isoDay, type Day } from "@/lib/finance/dates";
import {
  planChanges,
  reconcile,
  type Change,
  type PlanAccount,
  type PlanLine,
  type Reconciliation,
  changePosition,
  checkpointPosition,
} from "@/lib/finance/balances";
import {
  buildOverview,
  dueDays,
  outflowDays,
  resolveTransfers,
  type Overview,
  type PlanInput,
  type TransferLine,
  movementsBetween,
} from "@/lib/finance/plan";
import { nextOccurrence, occurrencesBetween, withinBounds, type Bounds } from "@/lib/finance/schedule";
import {
  defaultSettings,
  linkedIncome,
  linkedIncomeIds,
  type Account,
  type AmountsInput,
  type BalanceAccount,
  type BalanceCreate,
  type BookedLineDto,
  type BookedLineFilter,
  type Booking,
  type BalanceDto,
  type BufferBooking,
  type BufferWithdrawalCreate,
  type BufferWithdrawalDto,
  type BufferWithdrawalFilter,
  type CashBooking,
  type CashMovementCreate,
  type CashMovementDto,
  type CashMovementFilter,
  type CategoryCreate,
  type CategoryDto,
  type CategoryPatch,
  type Config,
  type CounterpartyCreate,
  type CounterpartyDto,
  type CounterpartyPatch,
  type DebtCreate,
  type DebtDto,
  type DebtFilter,
  type DebtPatch,
  type ExpenseCreate,
  type ExpenseDto,
  type ExpensePatch,
  type IncomeCreate,
  type IncomeDto,
  type IncomePatch,
  type OneOffIncomeCreate,
  type OneOffIncomeDto,
  type OneOffIncomeFilter,
  type OneOffIncomePatch,
  type OutingCreate,
  type OutingDto,
  type OutingPatch,
  type PlanBooking,
  type PotCreate,
  type PotDto,
  type PotKind,
  type PotPatch,
  type PotAssign,
  type PotAssignResult,
  type PotsSummaryDto,
  type PotTopUpBooking,
  type PotTopUpCreate,
  type PotTopUpDto,
  type PotTopUpFilter,
  type PotTopUpPatch,
  type Rebook,
  type SavingsAccountCreate,
  type SavingsAccountDto,
  type SavingsAccountPatch,
  type SavingsAccountRef,
  type SavingsTransferCreate,
  type SavingsTransferDto,
  type SavingsTransferFilter,
  type ScenarioCreate,
  type ScenarioDto,
  type ScenarioPatch,
  type Settings,
  type TransferAmount,
  type Cycle,
  type SpendingCreate,
  type SpendingDto,
  type SpendingFilter,
  type SpendingPatch,
  type TrendComparisonDto,
  type TrendDto,
  type TrendsDto,
  type TrendsFilter,
} from "@/lib/finance/schemas";
import { parseDay } from "@/lib/finance/dates";
import { cashBalanceAt, cashTimeline, type CashEntry } from "@/lib/finance/cash";
import { mainIncome, periodAt } from "@/lib/finance/period";
import {
  potBalance,
  potsPerTerm,
  potSummary,
  potTerm,
  savingPotStarts,
  toWithdraw,
  withoutPot,
  type PotTerm,
} from "@/lib/finance/pots";
import { inScenario } from "@/lib/finance/savings";
import { counted, countingDate, outingDates } from "@/lib/finance/spending";
import { earlyIncomes, leftoverToSave, refundedToPay, runningReserves, type PotReserve } from "@/lib/finance/leftover";
import { potEstimate, trend, type Comparison, type Trend, type TrendSpending } from "@/lib/finance/trends";
import { logger } from "@/server/log";
import { HttpError } from "@/server/http-error";
import * as schema from "@/server/db/schema";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lte, ne, notInArray, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";

const {
  balance,
  bookedLine,
  bufferWithdrawal,
  cashMovement,
  category,
  counterparty,
  counterpartyAlias,
  debt,
  expense,
  income,
  oneOffIncome,
  outing,
  pot,
  potTopUp,
  savingsAccount,
  savingsTransfer,
  scenario,
  settings,
  spending,
} = schema;

type Db = BunSQLiteDatabase<typeof schema>;
type StoredAmounts = schema.StoredAmounts;
type IncomeRow = typeof income.$inferSelect;
type ExpenseRow = typeof expense.$inferSelect;
type BalanceRow = typeof balance.$inferSelect;
type OutingRow = typeof outing.$inferSelect;
type CounterpartyRow = typeof counterparty.$inferSelect;
type SpendingRow = typeof spending.$inferSelect;
type DebtRow = typeof debt.$inferSelect;
type OneOffIncomeRow = typeof oneOffIncome.$inferSelect;
type SavingsTransferRow = typeof savingsTransfer.$inferSelect;
type PotRow = typeof pot.$inferSelect;
type PotTopUpRow = typeof potTopUp.$inferSelect;
type BufferWithdrawalRow = typeof bufferWithdrawal.$inferSelect;
type CashMovementRow = typeof cashMovement.$inferSelect;

const toCents = (euros: number) => Math.round(euros * 100);
const toEuros = (cents: number) => cents / 100;

const storedAmounts = (amounts: AmountsInput): StoredAmounts =>
  amounts.map((entry) => ({ from: entry.from, amount: toCents(entry.amount) }));
const amountsDto = (stored: StoredAmounts): AmountsInput =>
  stored.map((entry) => ({ from: entry.from, amount: toEuros(entry.amount) }));
/** A stored timeline (cents, ISO) as the plan's (cents, days). */
const planAmounts = (stored: StoredAmounts): Amounts => parseAmounts(stored);

const comparisonDto = (c: Comparison): TrendComparisonDto => ({
  start: isoDay(c.period.start),
  end: isoDay(c.period.end),
  through: isoDay(c.through),
  soFar: toEuros(c.soFar),
  earlier: c.earlier.map((p) => ({ start: isoDay(p.start), end: isoDay(p.end), spent: toEuros(p.spent) })),
  average: c.average === null ? null : toEuros(Math.round(c.average)),
  difference: c.average === null ? null : toEuros(c.soFar - Math.round(c.average)),
});
const trendDto = (t: Trend): TrendDto => ({ term: comparisonDto(t.term), week: comparisonDto(t.week) });
const storedPlanAmounts = (amounts: Amounts): StoredAmounts =>
  amounts.map((entry) => ({ from: entry.from === null ? null : isoDay(entry.from), amount: entry.amount }));

/** On create: `amounts`, or the one-amount shortcut from the beginning (the schemas require exactly one). */
const createdAmounts = (amounts: AmountsInput | undefined, amount: number | undefined): StoredAmounts =>
  storedAmounts(amounts ?? [{ from: null, amount: amount ?? 0 }]);

/**
 * On patch: `amounts` replaces the timeline; the shortcut changes the amount from `amountFrom` (default today) on,
 * so earlier occurrences keep theirs. Undefined: amounts unchanged.
 */
function patchedAmounts(
  patch: { amounts?: AmountsInput; amountFrom?: string },
  amount: number | undefined,
  current: () => StoredAmounts,
  today: Day,
): StoredAmounts | undefined {
  if (patch.amounts) return storedAmounts(patch.amounts);
  if (amount === undefined) return undefined;
  const from = patch.amountFrom ? parseDay(patch.amountFrom) : today;
  return storedPlanAmounts(changeFrom(planAmounts(current()), from, toCents(amount)));
}

/** A transfer's fixed amount in the plan: euros or a euro timeline → a timeline in cents. */
function planTransferAmount(amount: TransferAmount): PlanInput["transfers"][number]["amount"] {
  if (typeof amount === "number") return constantAmount(toCents(amount));
  if (Array.isArray(amount)) return planAmounts(storedAmounts(amount));
  return amount;
}

/** A fixed timeline that never changes is saved as plain euros, as before timelines. */
function normalizeTransferAmount(amount: TransferAmount): TransferAmount {
  if (!Array.isArray(amount)) return amount;
  const compact = amount.filter((entry, index) => index === 0 || entry.amount !== amount[index - 1].amount);
  return compact.length === 1 ? compact[0].amount : compact;
}

function incomeDto(row: IncomeRow): IncomeDto {
  return {
    id: row.id,
    name: row.name,
    amounts: amountsDto(row.amounts),
    cycle: row.cycle,
    main: row.main,
    active: row.active,
    scenarioIds: row.scenarioIds,
    note: row.note,
  };
}

function expenseDto(row: ExpenseRow): ExpenseDto {
  return {
    id: row.id,
    name: row.name,
    amounts: amountsDto(row.amounts),
    cycle: row.cycle,
    account: row.account,
    from: row.from,
    until: row.until,
    active: row.active,
    scenarioIds: row.scenarioIds,
    note: row.note,
  };
}

/** An expense's ISO bounds as days. */
const boundsOf = (row: { from: string | null; until: string | null }): Required<Bounds> => ({
  from: row.from === null ? null : parseDay(row.from),
  until: row.until === null ? null : parseDay(row.until),
});

/** "from 2026-01-01 until 2026-12-31", the set sides only. */
const boundsLabel = (row: { from: string | null; until: string | null }) =>
  [row.from && `from ${row.from}`, row.until && `until ${row.until}`].filter(Boolean).join(" ");

function potDto(row: PotRow): PotDto {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    amounts: amountsDto(row.amounts),
    from: row.from,
    until: row.until,
    active: row.active,
    scenarioIds: row.scenarioIds,
    note: row.note,
  };
}

/** A pot row as `PotInput`; `contributing` false (inactive, other scenario) gives no contributions. */
const potInput = (row: PotRow, contributing = true) => ({
  id: row.id,
  kind: row.kind,
  amounts: contributing ? planAmounts(row.amounts) : constantAmount(0),
  from: parseDay(row.from),
  until: row.until === null ? null : parseDay(row.until),
});

function potValues(
  { amountPerTerm: _amount, amountFrom: _from, amounts: _amounts, ...rest }: PotPatch,
  amounts?: StoredAmounts,
) {
  return { ...rest, amounts };
}

function potTopUpDto(row: PotTopUpRow): PotTopUpDto {
  return {
    id: row.id,
    potId: row.potId,
    date: row.date,
    time: row.time,
    amount: toEuros(row.amount),
    description: row.description,
    note: row.note,
  };
}

function bufferWithdrawalDto(row: BufferWithdrawalRow): BufferWithdrawalDto {
  return {
    id: row.id,
    date: row.date,
    time: row.time,
    amount: toEuros(row.amount),
    description: row.description,
    note: row.note,
  };
}

function cashMovementDto(row: CashMovementRow): CashMovementDto {
  return {
    id: row.id,
    date: row.date,
    time: row.time,
    amount: toEuros(row.amount),
    kind: row.kind,
    description: row.description,
    note: row.note,
  };
}

function balanceDto(row: BalanceRow): BalanceDto {
  return {
    id: row.id,
    account: row.account,
    savingsAccountId: row.savingsAccountId,
    amount: toEuros(row.amount),
    date: row.date,
    time: row.time,
  };
}

type SavingsAccountRow = typeof savingsAccount.$inferSelect;

const log = logger("repository");

/** Which way an item's amount timeline is being changed; never the amounts themselves. */
function logAmountChange(kind: string, id: number, patch: { amounts?: unknown; amountFrom?: string } & object) {
  if (patch.amounts !== undefined) log.info("amount timeline replaced", { kind, id });
  else if ("amount" in patch || "amountPerTerm" in patch) {
    log.info("amount changed from a date", { kind, id, from: patch.amountFrom ?? "today" });
  }
}

const scenarioColumns = { id: scenario.id, name: scenario.name, real: scenario.real, startDate: scenario.startDate };

function savingsTransferDto(row: SavingsTransferRow): SavingsTransferDto {
  return {
    id: row.id,
    savingsAccountId: row.savingsAccountId,
    date: row.date,
    time: row.time,
    amount: toEuros(row.amount),
    description: row.description,
    note: row.note,
  };
}

function savingsAccountDto(
  row: SavingsAccountRow,
  latest: BalanceRow | undefined,
  transfers: SavingsTransferRow[],
): SavingsAccountDto {
  return {
    id: row.id,
    name: row.name,
    iban: row.iban,
    until: row.until,
    withdrawals: row.withdrawals,
    scenarioIds: row.scenarioIds,
    note: row.note,
    balance: latest ? { amount: toEuros(latest.amount), date: latest.date, time: latest.time } : null,
    transfers: transfers.map(savingsTransferDto),
  };
}

function outingDto(row: OutingRow): OutingDto {
  return { id: row.id, name: row.name, date: row.date, endDate: row.endDate, note: row.note };
}

/** The range as stored: `endDate` needs `date` and lies after it; equal to `date` becomes null (a single day). */
function outingRange(date: string | null, endDate: string | null): { date: string | null; endDate: string | null } {
  if (endDate === null) return { date, endDate };
  if (date === null) throw new HttpError(400, "endDate: needs a date (clear endDate together with date)");
  if (endDate < date) throw new HttpError(400, `endDate: ${endDate} is before date ${date}`);
  return { date, endDate: endDate === date ? null : endDate };
}

type AliasRow = typeof counterpartyAlias.$inferSelect;
type BookedLineRow = typeof bookedLine.$inferSelect;

function counterpartyDto(row: CounterpartyRow, aliases: AliasRow[]): CounterpartyDto {
  const values = (kind: AliasRow["kind"]) =>
    aliases.filter((alias) => alias.counterpartyId === row.id && alias.kind === kind).map((alias) => alias.value);
  return {
    id: row.id,
    name: row.name,
    categoryId: row.categoryId,
    handling: row.handling,
    ibans: values("iban"),
    names: values("name"),
    note: row.note,
  };
}

/** The plan link stored on a booked line, null when it has none. */
function planOf(row: BookedLineRow): PlanBooking | null {
  const date = row.planDate ?? "";
  switch (row.planKind) {
    case null:
      return null;
    case "income":
      return { kind: "income", incomeId: row.planIncomeId!, date };
    case "expense":
    case "refund":
      return { kind: row.planKind, expenseId: row.planExpenseId!, date };
    case "transfer":
      return { kind: "transfer", transfer: row.planTransfer!, date };
    case "fixed":
      return { kind: "fixed" };
  }
}

/** Columns of a booked line for a plan link. */
function planColumns(plan: PlanBooking | null) {
  return {
    planKind: plan?.kind ?? null,
    planIncomeId: plan?.kind === "income" ? plan.incomeId : null,
    planExpenseId:
      plan?.kind === "expense" || plan?.kind === "refund"
        ? plan.expenseId
        : null,
    planTransfer: plan?.kind === "transfer" ? plan.transfer : null,
    planDate: plan && plan.kind !== "fixed" ? plan.date : null,
  };
}

/** What booked lines became, for the log: ids and counts only (a line key holds balances, a transfer name is free text). */
function bookedTargets(rows: BookedLineRow[]) {
  const targets = new Map<string, { target: string; id: number | null; lines: number }>();
  for (const row of rows) {
    const [target, id] =
      row.planKind !== null
        ? [`plan ${row.planKind}`, row.planIncomeId ?? row.planExpenseId]
        : row.spendingId !== null
          ? ["spending", row.spendingId]
          : row.oneOffIncomeId !== null
            ? ["oneOffIncome", row.oneOffIncomeId]
            : row.savingsTransferId !== null
              ? ["savingsTransfer", row.savingsTransferId]
              : row.bufferWithdrawalId !== null
                ? ["bufferWithdrawal", row.bufferWithdrawalId]
                : row.cashMovementId !== null
                  ? ["cashMovement", row.cashMovementId]
                  : row.potTopUpId !== null
                    ? ["potTopUp", row.potTopUpId]
                    : ["skipped", null];
    const entry = targets.get(`${target}-${id}`) ?? { target, id, lines: 0 };
    entry.lines++;
    targets.set(`${target}-${id}`, entry);
  }
  return [...targets.values()];
}

function bookedLineDto(row: BookedLineRow): BookedLineDto {
  return {
    key: row.key,
    date: row.date,
    amount: toEuros(row.amount),
    spendingId: row.spendingId,
    oneOffIncomeId: row.oneOffIncomeId,
    savingsTransferId: row.savingsTransferId,
    bufferWithdrawalId: row.bufferWithdrawalId,
    cashMovementId: row.cashMovementId,
    potTopUpId: row.potTopUpId,
    plan: planOf(row),
    skip: row.skipReason,
  };
}

type CategoryRow = typeof category.$inferSelect;
const categoryDto = (row: CategoryRow): CategoryDto => ({
  id: row.id,
  name: row.name,
  excluded: row.excluded,
});

function spendingDto(row: SpendingRow): SpendingDto {
  return {
    id: row.id,
    date: row.date,
    time: row.time,
    amount: toEuros(row.amount),
    description: row.description,
    categoryId: row.categoryId,
    outingId: row.outingId,
    counterpartyId: row.counterpartyId,
    potId: row.potId,
    cash: row.cash,
    note: row.note,
  };
}

function oneOffIncomeDto(row: OneOffIncomeRow): OneOffIncomeDto {
  return {
    id: row.id,
    date: row.date,
    time: row.time,
    amount: toEuros(row.amount),
    description: row.description,
    counterpartyId: row.counterpartyId,
    note: row.note,
  };
}

function oneOffIncomeValues(input: OneOffIncomePatch) {
  return {
    ...input,
    amount: input.amount === undefined ? undefined : toCents(input.amount),
  };
}

function debtDto(row: DebtRow): DebtDto {
  return {
    id: row.id,
    date: row.date,
    amount: toEuros(row.amount),
    description: row.description,
    creditor: row.creditor,
    categoryId: row.categoryId,
    outingId: row.outingId,
    potId: row.potId,
    spendingId: row.spendingId,
    note: row.note,
  };
}

/** Whether a movement is in the balance of a checkpoint: one without a time that day counts as before it. */
const inBalance = (row: { date: string; time: string | null }, checkpoint: { date: string; time: string | null }) =>
  row.date < checkpoint.date ||
  (row.date === checkpoint.date && (checkpoint.time === null || row.time === null || row.time <= checkpoint.time));

function spendingValues(input: SpendingPatch) {
  return {
    ...input,
    amount: input.amount === undefined ? undefined : toCents(input.amount),
  };
}

function incomeValues(
  { amount: _amount, amountFrom: _from, amounts: _amounts, ...rest }: IncomePatch,
  amounts?: StoredAmounts,
) {
  return { ...rest, amounts };
}

function expenseValues(
  { amount: _amount, amountFrom: _from, amounts: _amounts, ...rest }: ExpensePatch,
  amounts?: StoredAmounts,
) {
  return { ...rest, amounts };
}

/** Newest first; a checkpoint without a time is the end of its day, so after the timed ones. */
const newestCheckpointFirst = [
  desc(balance.date),
  desc(sql`${balance.time} is null`),
  desc(balance.time),
  desc(balance.id),
];

/** Newest first, as checkpoints: without a time is the start of the day for a transfer, so last that day. */
const newestTransferFirst = [
  desc(savingsTransfer.date),
  sql`${savingsTransfer.time} is null`,
  desc(savingsTransfer.time),
  desc(savingsTransfer.id),
];

const normalizeIban = (value: string) => value.replace(/\s+/g, "").toUpperCase();

function notFound(kind: string, id: number): never {
  throw new HttpError(404, `${kind} ${id} not found`);
}

/** SQLite unique constraint, e.g. a duplicate category name or IBAN. */
function conflict(error: unknown, message: string): never {
  if (error instanceof Error && error.message.includes("UNIQUE constraint failed")) throw new HttpError(409, message);
  throw error;
}

/** Upserts the settings row; `bufferIban` undefined keeps the saved one. */
function writeSettings(db: Pick<Db, "insert">, value: Settings) {
  const set = {
    transfers: value.transfers.map((transfer) => ({ ...transfer, amount: normalizeTransferAmount(transfer.amount) })),
    ...(value.bufferIban === undefined ? {} : { bufferIban: value.bufferIban && normalizeIban(value.bufferIban) }),
    ...(value.potsFrom === undefined ? {} : { potsFrom: value.potsFrom }),
    ...(value.leftoverAccountId === undefined ? {} : { leftoverAccountId: value.leftoverAccountId }),
  };
  db.insert(settings)
    .values({ id: 1, ...set })
    .onConflictDoUpdate({ target: settings.id, set })
    .run();
}

export function createRepository(db: Db) {
  function getIncome(id: number): IncomeDto {
    const row = db.select().from(income).where(eq(income.id, id)).get();
    return row ? incomeDto(row) : notFound("Income", id);
  }

  function getExpense(id: number): ExpenseDto {
    const row = db.select().from(expense).where(eq(expense.id, id)).get();
    return row ? expenseDto(row) : notFound("Expense", id);
  }

  function getPot(id: number): PotDto {
    const row = db.select().from(pot).where(eq(pot.id, id)).get();
    return row ? potDto(row) : notFound("Pot", id);
  }

  function getSettings(): Settings {
    const row = db.select().from(settings).where(eq(settings.id, 1)).get();
    return row
      ? { transfers: row.transfers, bufferIban: row.bufferIban, potsFrom: row.potsFrom, leftoverAccountId: row.leftoverAccountId }
      : defaultSettings;
  }

  /** 400 when the settings name a savings account for "Over" that doesn't exist. */
  function assertLeftoverAccount(target: Db | Tx, value: Settings, path = "leftoverAccountId") {
    const accountId = value.leftoverAccountId;
    if (accountId === undefined || accountId === null) return;
    const row = target.select({ id: savingsAccount.id }).from(savingsAccount).where(eq(savingsAccount.id, accountId)).get();
    if (!row) throw new HttpError(400, `${path}: savings account ${accountId} does not exist`);
  }

  /** What is linked to a pot: switching its kind would rewrite balances and "to withdraw" retroactively. */
  function potLinks(target: Db | Tx, id: number): { spendings: number; topUps: number } {
    const count = (table: typeof spending | typeof potTopUp) =>
      target
        .select({ count: sql<number>`count(*)` })
        .from(table)
        .where(eq(table.potId, id))
        .get()!.count;
    return { spendings: count(spending), topUps: count(potTopUp) };
  }

  /** 409 when the kind changes while spendings or top-ups are linked. */
  function assertKindChange(target: Db | Tx, id: number, current: PotKind, next: PotKind | undefined, path = "kind") {
    if (next === undefined || next === current) return;
    const links = potLinks(target, id);
    if (links.spendings || links.topUps) {
      log.warn("pot kind change refused: linked items", { id, from: current, to: next, ...links });
      throw new HttpError(
        409,
        `${path}: pot ${id} has ${links.spendings} spendings and ${links.topUps} top-ups; its kind can't change`,
      );
    }
    log.info("pot kind changed", { id, from: current, to: next });
  }

  /** A transfer may only take its amount from an income that exists. */
  function checkLinkedIncomes(value: Settings, known: Set<number>) {
    value.transfers.forEach((transfer, index) => {
      const income = linkedIncome(transfer.amount);
      if (income !== null && !known.has(income)) {
        throw new HttpError(400, `transfers[${index}].amount.income: income ${income} does not exist`);
      }
    });
  }

  function realScenarioId(): number {
    const row = db.select({ id: scenario.id }).from(scenario).where(eq(scenario.real, true)).get();
    if (!row) throw new Error("No real scenario; the migration creates one");
    return row.id;
  }

  function listScenarios(): ScenarioDto[] {
    return db
      .select(scenarioColumns)
      .from(scenario)
      .orderBy(desc(scenario.real), sql`${scenario.name} collate nocase`)
      .all();
  }

  /** Scenario ids must exist (foreign keys can't check a JSON list). */
  function assertScenarios(ids: number[] | null | undefined, path = "scenarioIds") {
    if (!ids) return;
    const known = new Set(listScenarios().map((row) => row.id));
    const missing = ids.filter((value) => !known.has(value));
    if (missing.length) throw new HttpError(400, `${path}: scenario ${missing.join(", ")} does not exist`);
  }

  /** Active pots of the real scenario, in cents. */
  function activePots(real = realScenarioId()) {
    return inScenario(db.select().from(pot).where(eq(pot.active, true)).orderBy(asc(pot.id)).all(), real);
  }

  /** Active incomes, expenses and pots of the real scenario, in cents. */
  function planInput(): PlanInput {
    const real = realScenarioId();
    return {
      incomes: inScenario(
        db.select().from(income).where(eq(income.active, true)).orderBy(asc(income.id)).all(),
        real,
      ).map((row) => ({ ...row, amounts: planAmounts(row.amounts) })),
      expenses: inScenario(
        db.select().from(expense).where(eq(expense.active, true)).orderBy(asc(expense.id)).all(),
        real,
      ).map((row) => ({ ...row, amounts: planAmounts(row.amounts), ...boundsOf(row) })),
      transfers: getSettings().transfers.map((transfer) => ({
        ...transfer,
        amount: planTransferAmount(transfer.amount),
      })),
      pots: activePots(real).map((row) => potInput(row)),
    };
  }

  function latestBalance(account: Account, onOrBefore: Day) {
    return db
      .select()
      .from(balance)
      .where(and(eq(balance.account, account), lte(balance.date, isoDay(onOrBefore))))
      .orderBy(...newestCheckpointFirst)
      .limit(1)
      .get();
  }

  function latestCheckpoint(account: BalanceAccount, savingsAccountId?: number) {
    return db
      .select()
      .from(balance)
      .where(
        and(
          eq(balance.account, account),
          savingsAccountId === undefined ? undefined : eq(balance.savingsAccountId, savingsAccountId),
        ),
      )
      .orderBy(...newestCheckpointFirst)
      .limit(1)
      .get();
  }

  function transfersOf(savingsAccountId: number) {
    return db
      .select()
      .from(savingsTransfer)
      .where(eq(savingsTransfer.savingsAccountId, savingsAccountId))
      .orderBy(...newestTransferFirst)
      .all();
  }

  function toSavingsAccountDto(row: SavingsAccountRow): SavingsAccountDto {
    return savingsAccountDto(row, latestCheckpoint("savings", row.id), transfersOf(row.id));
  }

  function getSavingsAccount(id: number): SavingsAccountDto {
    const row = db.select().from(savingsAccount).where(eq(savingsAccount.id, id)).get();
    return row ? toSavingsAccountDto(row) : notFound("Savings account", id);
  }

  /** By id, IBAN or name (case-insensitive); 400 when unknown or when the name isn't unique. */
  function resolveSavingsAccount(ref: SavingsAccountRef, path = "account"): SavingsAccountRow {
    const rows = db.select().from(savingsAccount).all();
    if (typeof ref === "number") {
      const row = rows.find((r) => r.id === ref);
      if (!row) throw new HttpError(400, `${path}: savings account ${ref} does not exist`);
      return row;
    }
    const byIban = rows.find((r) => r.iban !== null && r.iban === normalizeIban(ref));
    if (byIban) return byIban;
    const byName = rows.filter((r) => r.name.localeCompare(ref, "nl", { sensitivity: "accent" }) === 0);
    if (byName.length === 1) return byName[0];
    throw new HttpError(
      400,
      byName.length ? `${path}: more than one savings account is called "${ref}"; use its id` : `${path}: no savings account "${ref}"`,
    );
  }

  /** A withdrawal is real money that moved: not in the future. */
  function insertBufferWithdrawal(target: Db | Tx, input: BufferWithdrawalCreate, today: Day): BufferWithdrawalDto {
    const date = input.date ?? isoDay(today);
    if (date > isoDay(today)) throw new HttpError(400, "date: a buffer withdrawal can't be in the future");
    const row = target
      .insert(bufferWithdrawal)
      .values({
        date,
        time: input.time ?? null,
        amount: toCents(input.amount),
        description: input.description,
        note: input.note ?? null,
      })
      .returning()
      .get();
    return bufferWithdrawalDto(row);
  }

  /** A cash movement is real: not in the future. */
  function insertCashMovement(target: Db | Tx, input: CashMovementCreate, today: Day): CashMovementDto {
    const date = input.date ?? isoDay(today);
    if (date > isoDay(today)) throw new HttpError(400, "date: a cash movement can't be in the future");
    const row = target
      .insert(cashMovement)
      .values({
        date,
        time: input.time ?? null,
        amount: toCents(input.amount),
        kind: input.kind,
        description: input.description,
        note: input.note ?? null,
      })
      .returning()
      .get();
    log.info("cash movement created", { id: row.id, kind: row.kind, date: row.date });
    return cashMovementDto(row);
  }

  /** Top-ups only go to saving pots (running pots move no money); 400 otherwise. */
  function assertSavingPot(target: Db | Tx, potId: number, path = "potId") {
    const row = target.select({ kind: pot.kind }).from(pot).where(eq(pot.id, potId)).get();
    if (!row) throw new HttpError(400, `${path}: pot ${potId} does not exist`);
    if (row.kind !== "saving") throw new HttpError(400, `${path}: pot ${potId} is a running pot; only saving pots get top-ups`);
  }

  /** A top-up is real money that moved: not in the future. */
  function insertPotTopUp(target: Db | Tx, input: PotTopUpCreate, today: Day, path = "potId"): PotTopUpDto {
    const date = input.date ?? isoDay(today);
    if (date > isoDay(today)) throw new HttpError(400, "date: a pot top-up can't be in the future");
    assertSavingPot(target, input.potId, path);
    const row = target
      .insert(potTopUp)
      .values({
        potId: input.potId,
        date,
        time: input.time ?? null,
        amount: toCents(input.amount),
        description: input.description,
        note: input.note ?? null,
      })
      .returning()
      .get();
    log.info("pot top-up created", { id: row.id, potId: row.potId, date: row.date });
    return potTopUpDto(row);
  }

  /** A transfer is real money that moved: not in the future. */
  function insertSavingsTransfer(target: Db | Tx, input: SavingsTransferCreate, today: Day): SavingsTransferDto {
    const date = input.date ?? isoDay(today);
    if (date > isoDay(today)) throw new HttpError(400, "date: a savings transfer can't be in the future");
    const row = target
      .insert(savingsTransfer)
      .values({
        savingsAccountId: input.savingsAccountId,
        date,
        time: input.time ?? null,
        amount: toCents(input.amount),
        description: input.description,
        note: input.note ?? null,
      })
      .returning()
      .get();
    return savingsTransferDto(row);
  }

  function assertNotFuture(date: string, today: Day) {
    if (date > isoDay(today)) throw new HttpError(400, "date: a checkpoint can't be in the future");
  }

  function assertDebtDate(date: string, today: Day) {
    if (date > isoDay(today)) throw new HttpError(400, "date: a debt can't be in the future");
  }

  /** Foreign keys aren't enforced (bun:sqlite has them off), so check references here. */
  function assertRefs(refs: {
    categoryId?: number | null;
    outingId?: number | null;
    counterpartyId?: number | null;
    potId?: number | null;
  }) {
    const missing = (table: typeof category | typeof outing | typeof counterparty | typeof pot, id: number) =>
      !db.select({ id: table.id }).from(table).where(eq(table.id, id)).get();
    if (refs.categoryId != null && missing(category, refs.categoryId)) {
      throw new HttpError(400, `categoryId: category ${refs.categoryId} does not exist`);
    }
    if (refs.outingId != null && missing(outing, refs.outingId)) {
      throw new HttpError(400, `outingId: outing ${refs.outingId} does not exist`);
    }
    if (refs.counterpartyId != null && missing(counterparty, refs.counterpartyId)) {
      throw new HttpError(400, `counterpartyId: counterparty ${refs.counterpartyId} does not exist`);
    }
    if (refs.potId != null && missing(pot, refs.potId)) {
      throw new HttpError(400, `potId: pot ${refs.potId} does not exist`);
    }
  }

  function getOuting(id: number): OutingDto {
    const row = db.select().from(outing).where(eq(outing.id, id)).get();
    return row ? outingDto(row) : notFound("Outing", id);
  }

  function getCounterparty(id: number): CounterpartyDto {
    const row = db.select().from(counterparty).where(eq(counterparty.id, id)).get();
    if (!row) notFound("Counterparty", id);
    return counterpartyDto(row, db.select().from(counterpartyAlias).where(eq(counterpartyAlias.counterpartyId, id)).all());
  }

  type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

  /** Without a categoryId the counterparty's default category is used. */
  function insertSpending(target: Db | Tx, input: SpendingCreate, today: Day): SpendingDto {
    assertRefs(input);
    const categoryId =
      input.categoryId !== undefined
        ? input.categoryId
        : input.counterpartyId
          ? getCounterparty(input.counterpartyId).categoryId
          : null;
    const row = target
      .insert(spending)
      .values({
        date: input.date ?? isoDay(today),
        time: input.time ?? null,
        amount: toCents(input.amount),
        description: input.description,
        categoryId,
        outingId: input.outingId ?? null,
        counterpartyId: input.counterpartyId ?? null,
        potId: input.potId ?? null,
        cash: input.cash ?? false,
        note: input.note ?? null,
      })
      .returning()
      .get();
    if (input.debtIds?.length) settleDebts(target, input.debtIds, row.id);
    return spendingDto(row);
  }

  /** 400 unless every debt exists and is open. */
  function settleDebts(target: Db | Tx, ids: number[], spendingId: number) {
    for (const id of ids) {
      const row = target.select({ spendingId: debt.spendingId }).from(debt).where(eq(debt.id, id)).get();
      if (!row) throw new HttpError(400, `debtIds: debt ${id} does not exist`);
      if (row.spendingId !== null) throw new HttpError(400, `debtIds: debt ${id} is already settled by spending ${row.spendingId}`);
      target.update(debt).set({ spendingId }).where(eq(debt.id, id)).run();
    }
    log.info("debts settled", { ids, spendingId });
  }

  /** Debts settled by spendings that go away are open again. */
  function reopenDebts(tx: Tx, spendingIds: number[]) {
    const reopened = tx.update(debt).set({ spendingId: null }).where(inArray(debt.spendingId, spendingIds)).returning({ id: debt.id }).all();
    if (reopened.length) log.info("debts reopened", { ids: reopened.map((row) => row.id) });
  }

  /**
   * Debts that still have to come off a current-account checkpoint: open ones, and settled ones whose spending was paid
   * after it (their money is still in the balance). Paid with cash: it never will.
   */
  function owedAt(checkpoint: { date: string; time: string | null }, today: Day): DebtRow[] {
    return db
      .select({ debt, paid: { date: spending.date, time: spending.time, cash: spending.cash } })
      .from(debt)
      .leftJoin(spending, eq(spending.id, debt.spendingId))
      .where(lte(debt.date, isoDay(today)))
      .orderBy(asc(debt.date), asc(debt.id))
      .all()
      .filter(({ paid }) => paid === null || (!paid.cash && !inBalance(paid, checkpoint)))
      .map((row) => row.debt);
  }

  function getDebt(id: number): DebtDto {
    const row = db.select().from(debt).where(eq(debt.id, id)).get();
    return row ? debtDto(row) : notFound("Debt", id);
  }

  function insertOneOffIncome(target: Db | Tx, input: OneOffIncomeCreate, today: Day): OneOffIncomeDto {
    assertRefs(input);
    const row = target
      .insert(oneOffIncome)
      .values({
        date: input.date ?? isoDay(today),
        time: input.time ?? null,
        amount: toCents(input.amount),
        description: input.description,
        counterpartyId: input.counterpartyId ?? null,
        note: input.note ?? null,
      })
      .returning()
      .get();
    return oneOffIncomeDto(row);
  }

  function getOneOffIncome(id: number): OneOffIncomeDto {
    const row = db.select().from(oneOffIncome).where(eq(oneOffIncome.id, id)).get();
    return row ? oneOffIncomeDto(row) : notFound("One-off income", id);
  }

  /** Replaces the aliases of one kind; an alias of another counterparty is a 409. */
  function setAliases(tx: Tx, counterpartyId: number, kind: AliasRow["kind"], values: string[] | undefined) {
    if (values === undefined) return;
    tx.delete(counterpartyAlias)
      .where(and(eq(counterpartyAlias.counterpartyId, counterpartyId), eq(counterpartyAlias.kind, kind)))
      .run();
    for (const value of values) {
      const taken = tx
        .select({ name: counterparty.name })
        .from(counterpartyAlias)
        .innerJoin(counterparty, eq(counterparty.id, counterpartyAlias.counterpartyId))
        .where(and(eq(counterpartyAlias.kind, kind), eq(counterpartyAlias.value, value)))
        .get();
      if (taken) throw new HttpError(409, `${kind === "iban" ? "IBAN" : "Naam"} ${value} hoort al bij ${taken.name}`);
      tx.insert(counterpartyAlias).values({ counterpartyId, kind, value }).run();
    }
  }

  function getSpending(id: number): SpendingDto {
    const row = db.select().from(spending).where(eq(spending.id, id)).get();
    return row ? spendingDto(row) : notFound("Spending", id);
  }

  /** "does not exist" or why it isn't in the plan. */
  function notInPlan(
    table: typeof income | typeof expense,
    kind: string,
    id: number,
  ): string {
    const row = db
      .select({ id: table.id, active: table.active })
      .from(table)
      .where(eq(table.id, id))
      .get();
    if (!row) return `${kind} ${id} does not exist`;
    return row.active
      ? `${kind} ${id} is not in the real scenario`
      : `${kind} ${id} is inactive`;
  }

  /**
   * A plan link must point at an active item of the real scenario and at a real occurrence of it (the error lists
   * the nearest ones). Incomes and refunds are money in, expenses and transfers money out.
   */
  function assertPlan(
    plan: PlanBooking,
    lines: { key: string; amount: number }[],
    path: string,
    input: PlanInput,
  ) {
    if (plan.kind === "fixed") return;
    const day = parseDay(plan.date);
    let label: string;
    let occurrences: (after: Day, until: Day) => Day[];
    let moneyIn: boolean;
    switch (plan.kind) {
      case "income": {
        const item = input.incomes.find((row) => row.id === plan.incomeId);
        if (!item)
          throw new HttpError(
            400,
            `${path}.incomeId: ${notInPlan(income, "income", plan.incomeId)}`,
          );
        label = `a day of income ${plan.incomeId} (${item.name})`;
        occurrences = (after, until) =>
          occurrencesBetween(item.cycle, after, until);
        moneyIn = true;
        break;
      }
      case "expense":
      case "refund": {
        const item = input.expenses.find((row) => row.id === plan.expenseId);
        if (!item)
          throw new HttpError(
            400,
            `${path}.expenseId: ${notInPlan(expense, "expense", plan.expenseId)}`,
          );
        if (item.account !== "current") {
          throw new HttpError(
            400,
            `${path}.expenseId: expense ${plan.expenseId} (${item.name}) is charged to the fixed-costs account, not the current account`,
          );
        }
        const unbounded = { ...item, from: null, until: null };
        const days = plan.kind === "expense" ? dueDays : outflowDays;
        if (!withinBounds(day, item) && days(unbounded, day - 1, day).includes(day)) {
          const bounds = boundsLabel({
            from: item.from == null ? null : isoDay(item.from),
            until: item.until == null ? null : isoDay(item.until),
          });
          throw new HttpError(
            400,
            `${path}.date: ${plan.date} is outside expense ${plan.expenseId} (${item.name}), which runs ${bounds}`,
          );
        }
        label =
          plan.kind === "expense"
            ? `a due day of expense ${plan.expenseId} (${item.name})`
            : `a refund day (the day before a due day) of expense ${plan.expenseId} (${item.name})`;
        occurrences = (after, until) => days(item, after, until);
        moneyIn = plan.kind === "refund";
        break;
      }
      case "transfer": {
        const item = input.transfers.find((row) => row.name === plan.transfer);
        if (!item) {
          const names = input.transfers
            .map((row) => `"${row.name}"`)
            .join(", ");
          throw new HttpError(
            400,
            `${path}.transfer: no transfer "${plan.transfer}" in the settings; there are ${names}`,
          );
        }
        label = `a day of transfer "${item.name}"`;
        occurrences = (after, until) =>
          occurrencesBetween(item.cycle, after, until);
        moneyIn = false;
        break;
      }
    }
    const around = occurrences(day - 400, day + 400);
    if (!around.includes(day)) {
      const nearest = [...around]
        .sort((a, b) => Math.abs(a - day) - Math.abs(b - day) || a - b)
        .slice(0, 3)
        .sort((a, b) => a - b);
      throw new HttpError(
        400,
        `${path}.date: ${plan.date} is not ${label}; nearest: ${nearest.map(isoDay).join(", ") || "none"}`,
      );
    }
    // A line against the direction (a refunded incasso) is fine as long as the occurrence, together with the
    // lines already linked to it, still goes the planned way.
    const fits = (cents: number) => (moneyIn ? cents > 0 : cents < 0);
    const keys = new Set(lines.map((line) => line.key));
    const columns = planColumns(plan);
    const linked = db
      .select({ key: bookedLine.key, amount: bookedLine.amount })
      .from(bookedLine)
      .where(
        and(
          eq(bookedLine.planKind, plan.kind),
          eq(bookedLine.planDate, plan.date),
          plan.kind === "income"
            ? eq(bookedLine.planIncomeId, plan.incomeId)
            : plan.kind === "transfer"
              ? eq(bookedLine.planTransfer, plan.transfer)
              : eq(bookedLine.planExpenseId, columns.planExpenseId!),
        ),
      )
      .all()
      .filter((row) => !keys.has(row.key))
      .map((row) => row.amount);
    const amounts = [...lines.map((line) => toCents(line.amount)), ...linked];
    if (!amounts.some(fits)) {
      const index = lines.findIndex((line) => !fits(toCents(line.amount)));
      throw new HttpError(
        400,
        `lines[${index}].amount: ${lines[index].amount} doesn't fit ${plan.kind}, which is money ${moneyIn ? "in (positive)" : "out (negative)"}`,
      );
    }
    const total = amounts.reduce((sum, cents) => sum + cents, 0);
    if (moneyIn ? total < 0 : total > 0) {
      throw new HttpError(
        400,
        `lines: with the lines already linked this ${plan.kind} adds up to ${toEuros(total)}, but it is money ${moneyIn ? "in (positive)" : "out (negative)"}`,
      );
    }
  }

  type BookingLine = Booking["lines"][number];
  /** A booking item, validated and resolved, ready to insert. */
  type Prepared = {
    lines: BookingLine[];
    spending?: SpendingCreate;
    income?: OneOffIncomeCreate;
    savings?: SavingsTransferCreate;
    buffer?: BufferWithdrawalCreate;
    cash?: CashMovementCreate;
    potTopUp?: PotTopUpCreate;
    plan?: PlanBooking;
  };
  type Booked =
    | SpendingDto
    | OneOffIncomeDto
    | SavingsTransferDto
    | BufferWithdrawalDto
    | CashMovementDto
    | PotTopUpDto
    | null;

  const skipGone =
    "skipping is no longer possible: book the lines as a spending, income (one-off income), savings (savings transfer), buffer (buffer withdrawal), cash (cash withdrawal or deposit), potTopUp (top-up of a saving pot) or plan (income, expense, refund, transfer or fixed)";

  /** Validates a booking item; errors start with `path`. */
  function prepareBooking(
    item: Booking,
    path: string,
    input: () => PlanInput,
  ): Prepared {
    const prefixed = (field: string, check: () => void) => {
      try {
        check();
      } catch (error) {
        if (error instanceof HttpError)
          throw new HttpError(error.status, `${path}.${field}${error.message}`);
        throw error;
      }
    };
    if ("skip" in item) throw new HttpError(400, `${path}.skip: ${skipGone}`);
    if ("spending" in item) {
      prefixed("spending.", () => assertRefs(item.spending));
      return { lines: item.lines, spending: item.spending };
    }
    if ("income" in item) {
      prefixed("income.", () => assertRefs(item.income));
      return { lines: item.lines, income: item.income };
    }
    if ("plan" in item) {
      prefixed("", () => assertPlan(item.plan, item.lines, "plan", input()));
      return { lines: item.lines, plan: item.plan };
    }
    if ("buffer" in item) return { lines: item.lines, buffer: prepareBuffer(item.buffer, item.lines, path) };
    if ("cash" in item) return { lines: item.lines, cash: prepareCash(item.cash, item.lines, path) };
    if ("potTopUp" in item) {
      prefixed("potTopUp.", () => assertSavingPot(db, item.potTopUp.potId));
      return { lines: item.lines, potTopUp: preparePotTopUp(item.potTopUp, item.lines, path) };
    }
    const { account, amount, date, ...rest } = item.savings;
    const total = item.lines.reduce(
      (sum, line) => sum + toCents(line.amount),
      0,
    );
    if (amount === undefined && total === 0) {
      throw new HttpError(
        400,
        `${path}.savings.amount: the lines add up to 0; give an amount`,
      );
    }
    return {
      lines: item.lines,
      savings: {
        ...rest,
        savingsAccountId: resolveSavingsAccount(
          account,
          `${path}.savings.account`,
        ).id,
        date: date ?? item.lines[0].date,
        amount: amount ?? toEuros(total),
      },
    };
  }

  /** Money back from the buffer account: in on the current account, amount defaults to the lines' sum. */
  function prepareBuffer(buffer: BufferBooking, lines: BookingLine[], path: string): BufferWithdrawalCreate {
    const { amount, date, ...rest } = buffer;
    const total = lines.reduce((sum, line) => sum + toCents(line.amount), 0);
    if (amount === undefined && total <= 0) {
      throw new HttpError(
        400,
        `${path}.buffer.amount: the lines add up to ${toEuros(total)}, but a buffer withdrawal is money in (positive)`,
      );
    }
    return { ...rest, date: date ?? lines[0].date, amount: amount ?? toEuros(total) };
  }

  /** Money to the buffer account for a saving pot: out on the current account, amount defaults to minus the lines' sum. */
  function preparePotTopUp(topUp: PotTopUpBooking, lines: BookingLine[], path: string): PotTopUpCreate {
    const { amount, date, ...rest } = topUp;
    const total = lines.reduce((sum, line) => sum + toCents(line.amount), 0);
    if (amount === undefined && total >= 0) {
      throw new HttpError(
        400,
        `${path}.potTopUp.amount: the lines add up to ${toEuros(total)}, but a pot top-up is money out (negative)`,
      );
    }
    return { ...rest, date: date ?? lines[0].date, amount: amount ?? toEuros(-total) };
  }

  /**
   * Cash lines on the current account: all money out is a withdrawal of minus their sum, all money in (cash put back
   * on the account) a deposit of their sum; on the first line's date.
   */
  function prepareCash(cash: CashBooking, lines: BookingLine[], path: string): CashMovementCreate {
    const amounts = lines.map((line) => toCents(line.amount));
    const total = amounts.reduce((sum, amount) => sum + amount, 0);
    const kind = amounts.every((amount) => amount < 0) ? "withdrawal" : amounts.every((amount) => amount > 0) ? "deposit" : null;
    if (!kind) {
      log.warn("cash booking rejected: lines mix money in and out", { path, lines: lines.length });
      throw new HttpError(
        400,
        `${path}.cash: the lines must be all money out (a cash withdrawal) or all money in (a cash deposit)`,
      );
    }
    return { ...cash, kind, date: lines[0].date, amount: toEuros(Math.abs(total)) };
  }

  function insertBooking(tx: Tx, item: Prepared, today: Day): Booked {
    const spent = item.spending
      ? insertSpending(tx, item.spending, today)
      : null;
    const received = item.income
      ? insertOneOffIncome(tx, item.income, today)
      : null;
    const transfer = item.savings
      ? insertSavingsTransfer(tx, item.savings, today)
      : null;
    const withdrawal = item.buffer ? insertBufferWithdrawal(tx, item.buffer, today) : null;
    const cash = item.cash ? insertCashMovement(tx, item.cash, today) : null;
    const topUp = item.potTopUp ? insertPotTopUp(tx, item.potTopUp, today) : null;
    for (const line of item.lines) {
      tx.insert(bookedLine)
        .values({
          key: line.key,
          date: line.date,
          amount: toCents(line.amount),
          spendingId: spent?.id ?? null,
          oneOffIncomeId: received?.id ?? null,
          savingsTransferId: transfer?.id ?? null,
          bufferWithdrawalId: withdrawal?.id ?? null,
          cashMovementId: cash?.id ?? null,
          potTopUpId: topUp?.id ?? null,
          ...planColumns(item.plan ?? null),
          skipReason: null,
        })
        .run();
    }
    return spent ?? received ?? transfer ?? withdrawal ?? cash ?? topUp;
  }

  /** Every booked line linked to the plan, named after its item, for reconciling. */
  function planLines(account: PlanAccount): PlanLine[] {
    const incomeNames = new Map(
      db
        .select({ id: income.id, name: income.name })
        .from(income)
        .all()
        .map((r) => [r.id, r.name]),
    );
    const expenseNames = new Map(
      db
        .select({ id: expense.id, name: expense.name })
        .from(expense)
        .all()
        .map((r) => [r.id, r.name]),
    );
    return db
      .select()
      .from(bookedLine)
      .where(isNotNull(bookedLine.planKind))
      .all()
      .map((row): PlanLine => {
        const plan = planOf(row)!;
        const base = { day: parseDay(row.date), amount: row.amount };
        switch (plan.kind) {
          case "income":
            return {
              ...base,
              name:
                incomeNames.get(plan.incomeId) ?? `Inkomen ${plan.incomeId}`,
              link: {
                kind: "income",
                incomeId: plan.incomeId,
                day: parseDay(plan.date),
              },
            };
          case "expense":
          case "refund":
            return {
              ...base,
              name:
                expenseNames.get(plan.expenseId) ??
                `Vaste last ${plan.expenseId}`,
              link: {
                kind: plan.kind,
                expenseId: plan.expenseId,
                day: parseDay(plan.date),
              },
            };
          case "transfer":
            return {
              ...base,
              name: plan.transfer,
              link: {
                kind: "transfer",
                transfer: plan.transfer,
                day: parseDay(plan.date),
              },
            };
          case "fixed":
            return {
              ...base,
              name:
                account === "current"
                  ? "Vaste lastenrekening"
                  : "Lopende rekening",
              link: { kind: "fixed" },
            };
        }
      });
  }

    /**
   * An account's checkpoints, each compared with what it should have been, and its expected balance per day
   * from `from` through `until`: the real scenario's incomes, expenses and transfers (buffer transfers on the
   * current and buffer account), the spendings not paid with cash, one-off incomes and cash withdrawals and deposits
   * (current account), the savings transfers, buffer withdrawals and pot top-ups (both sides) and the planned withdrawals after `today` (savings; earlier ones are history,
   * the real ones are transfers).
   */
  function reconcileAccount(
    account: BalanceAccount,
    savingsAccountId: number | null,
    from: Day,
    until: Day,
    today: Day,
  ): Reconciliation {
    const rows = db
      .select()
      .from(balance)
      .where(
        and(
          eq(balance.account, account),
          savingsAccountId === null ? undefined : eq(balance.savingsAccountId, savingsAccountId),
        ),
      )
      .all();
    const checkpoints = rows.map((row) => ({ id: row.id, day: parseDay(row.date), time: row.time, amount: row.amount }));
    const first = Math.min(from, ...checkpoints.map((checkpoint) => checkpoint.day));
    const after = first - 1;
    let changes: Change[];
    const transfers = db
      .select({ transfer: savingsTransfer, account: savingsAccount.name })
      .from(savingsTransfer)
      .innerJoin(savingsAccount, eq(savingsAccount.id, savingsTransfer.savingsAccountId))
      .where(
        and(
          gte(savingsTransfer.date, isoDay(after + 1)),
          lte(savingsTransfer.date, isoDay(until)),
          account === "savings" ? eq(savingsTransfer.savingsAccountId, savingsAccountId ?? -1) : undefined,
        ),
      )
      .all();
    if (account === "savings") {
      const withdrawals = savingsAccountId === null ? [] : getSavingsAccount(savingsAccountId).withdrawals;
      changes = withdrawals
        .map((w): Change => ({ day: parseDay(w.date), time: null, name: w.name, amount: -toCents(w.amount), kind: "withdrawal" }))
        .filter((change) => change.day > Math.max(after, today) && change.day <= until);
      for (const { transfer } of transfers) {
        changes.push({
          day: parseDay(transfer.date),
          time: transfer.time,
          name: transfer.description,
          amount: -transfer.amount,
          kind: transfer.amount > 0 ? "toCurrent" : "fromCurrent",
        });
      }
    } else {
      changes = planChanges(
        planInput(),
        account,
        after,
        until,
        planLines(account),
      );
      const withdrawals = db
        .select()
        .from(bufferWithdrawal)
        .where(and(gte(bufferWithdrawal.date, isoDay(after + 1)), lte(bufferWithdrawal.date, isoDay(until))))
        .all();
      if (account !== "fixed") {
        for (const row of withdrawals) {
          changes.push({
            day: parseDay(row.date),
            time: row.time,
            name: row.description,
            amount: account === "current" ? row.amount : -row.amount,
            kind: account === "current" ? "fromBuffer" : "toCurrent",
          });
        }
        const topUps = db
          .select({ topUp: potTopUp, pot: pot.name })
          .from(potTopUp)
          .innerJoin(pot, eq(pot.id, potTopUp.potId))
          .where(and(gte(potTopUp.date, isoDay(after + 1)), lte(potTopUp.date, isoDay(until))))
          .all();
        for (const { topUp, pot: name } of topUps) {
          changes.push({
            day: parseDay(topUp.date),
            time: topUp.time,
            name: `${name}: ${topUp.description}`,
            amount: account === "current" ? -topUp.amount : topUp.amount,
            kind: account === "current" ? "toPot" : "potTopUp",
          });
        }
      }
      if (account === "current") {
        const rows = db
          .select()
          .from(spending)
          .where(
            and(gte(spending.date, isoDay(after + 1)), lte(spending.date, isoDay(until)), eq(spending.cash, false)),
          )
          .all();
        for (const row of rows) {
          changes.push({ day: parseDay(row.date), time: row.time, name: row.description, amount: -row.amount, kind: "spending" });
        }
        const cashMovements = db
          .select()
          .from(cashMovement)
          .where(
            and(
              inArray(cashMovement.kind, ["withdrawal", "deposit"]),
              gte(cashMovement.date, isoDay(after + 1)),
              lte(cashMovement.date, isoDay(until)),
            ),
          )
          .all();
        for (const row of cashMovements) {
          const deposit = row.kind === "deposit";
          changes.push({
            day: parseDay(row.date),
            time: row.time,
            name: row.description,
            amount: deposit ? row.amount : -row.amount,
            kind: deposit ? "fromCash" : "toCash",
          });
        }
        const incomes = db
          .select()
          .from(oneOffIncome)
          .where(and(gte(oneOffIncome.date, isoDay(after + 1)), lte(oneOffIncome.date, isoDay(until))))
          .all();
        for (const row of incomes) {
          changes.push({ day: parseDay(row.date), time: row.time, name: row.description, amount: row.amount, kind: "oneOffIncome" });
        }
        for (const { transfer, account: name } of transfers) {
          changes.push({
            day: parseDay(transfer.date),
            time: transfer.time,
            name: `${name}: ${transfer.description}`,
            amount: transfer.amount,
            kind: transfer.amount > 0 ? "fromSavings" : "toSavings",
          });
        }
      }
    }
    return reconcile(checkpoints, changes, from, until);
  }

  /**
   * Saving-pot spendings (not paid with cash: those never left the current account) minus buffer withdrawals up to a
   * checkpoint: what its balance misses because saving-pot purchases haven't come back from the buffer account yet.
   * Running-pot spendings are paid from the current account for good. Same day: with a time after the checkpoint's,
   * it's after it.
   */
  function toWithdrawAt(checkpoint: { date: string; time: string | null }) {
    const upTo = (row: { date: string; time: string | null }) => inBalance(row, checkpoint);
    const spendings = db
      .select({ potId: spending.potId, date: spending.date, time: spending.time, amount: spending.amount })
      .from(spending)
      .where(and(isNotNull(spending.potId), eq(spending.cash, false), lte(spending.date, checkpoint.date)))
      .all()
      .filter(upTo);
    const withdrawals = db
      .select({ date: bufferWithdrawal.date, time: bufferWithdrawal.time, amount: bufferWithdrawal.amount })
      .from(bufferWithdrawal)
      .where(lte(bufferWithdrawal.date, checkpoint.date))
      .all()
      .filter(upTo);
    return toWithdraw(
      spendings,
      withdrawals,
      savingPotStarts(db.select({ id: pot.id, kind: pot.kind, from: pot.from }).from(pot).all()),
    );
  }

  /**
   * What the running pots still hold of the termijn of `today`, against a current-account checkpoint: only spendings
   * paid by the checkpoint (same rule as `toWithdrawAt`) have left the balance; cash ones too, their money left at the
   * ATM. `owed` debts count as spent: free to spend is already lower by them.
   */
  function reservesAt(checkpoint: { date: string; time: string | null }, today: Day, owed: DebtRow[]): PotReserve[] {
    const cycle = mainIncome(planInput().incomes)?.cycle;
    const dates = outingDates(db.select({ id: outing.id, date: outing.date }).from(outing).all());
    const spendings = db
      .select({ potId: spending.potId, date: spending.date, time: spending.time, outingId: spending.outingId, amount: spending.amount })
      .from(spending)
      .where(and(isNotNull(spending.potId), lte(spending.date, checkpoint.date)))
      .all()
      .filter((row) => inBalance(row, checkpoint))
      .concat(owed.map((row) => ({ ...row, time: null })))
      .map((row) => ({ potId: row.potId, day: parseDay(countingDate(row, dates)), paid: parseDay(row.date), amount: row.amount }));
    return runningReserves(activePots().map((row) => potInput(row)), spendings, cycle, today);
  }

  /**
   * What the buffer account misses for the saving pots (cents, never below 0): the pots plus what is still to be
   * withdrawn − its expected balance today − the buffer transfers still planned this termijn. `since` a
   * current-account checkpoint: as of that balance, so money moved after it still counts as missing.
   */
  function bufferMissing(buffer: { pots: number; toWithdraw: number }, expected: number | null, today: Day, since?: { day: Day; time: string | null }) {
    if (expected === null) return 0;
    const input = planInput();
    const planned = movementsBetween(input, since?.day ?? today, periodAt(mainIncome(input.incomes)?.cycle, today).end)
      .filter((movement) => movement.kind === "buffer")
      .reduce((total, movement) => total + movement.amount, 0);
    let moved = 0;
    if (since) {
      const { checkpoints, since: latest } = reconcileAccount("buffer", null, today, today, today);
      moved = [...checkpoints.flatMap((checkpoint) => checkpoint.changes), ...latest]
        .filter((change) => change.kind === "fromCurrent" || change.kind === "potTopUp")
        .filter((change) => changePosition(change) > checkpointPosition(since))
        .reduce((total, change) => total + change.amount, 0);
    }
    return Math.max(0, buffer.pots + buffer.toWithdraw - expected + moved - planned);
  }

  const linesByKey = (keys: string[]) => db.select().from(bookedLine).where(inArray(bookedLine.key, keys)).all();

  /**
   * Transfers linked to an income that moved less than that income's latest payment, from the booked bank lines up to
   * `day` only (cents). Judged once the lines run past the transfer's day.
   */
  function incomeTransferShortages(day: Day): IncomeTransferShortage[] {
    const upTo = lte(bookedLine.date, isoDay(day));
    const last = db.select({ date: sql<string | null>`max(${bookedLine.date})` }).from(bookedLine).where(upTo).get()?.date;
    if (!last) return [];
    return planInput().transfers.flatMap((transfer): IncomeTransferShortage[] => {
      if (typeof transfer.amount !== "object" || !("income" in transfer.amount)) return [];
      const payment = db
        .select({ date: bookedLine.planDate, amount: sql<number>`sum(${bookedLine.amount})` })
        .from(bookedLine)
        .where(and(eq(bookedLine.planKind, "income"), eq(bookedLine.planIncomeId, transfer.amount.income), upTo))
        .groupBy(bookedLine.planDate)
        .orderBy(desc(bookedLine.planDate))
        .limit(1)
        .get();
      if (!payment?.date) return [];
      const planned = nextOccurrence(transfer.cycle, parseDay(payment.date) - 1);
      if (parseDay(last) <= planned) return [];
      const moved = db
        .select({ amount: sql<number>`coalesce(-sum(${bookedLine.amount}), 0)` })
        .from(bookedLine)
        .where(
          and(eq(bookedLine.planKind, "transfer"), eq(bookedLine.planTransfer, transfer.name), eq(bookedLine.planDate, isoDay(planned)), upTo),
        )
        .get()!.amount;
      if (moved >= payment.amount) return [];
      return [{ name: transfer.name, account: transfer.account ?? "fixed", day: planned, received: payment.amount, moved, missing: payment.amount - moved }];
    });
  }

  /** Lazily, once: the real scenario's plan, for validating plan links. */
  function lazyPlanInput(): () => PlanInput {
    let cached: PlanInput | undefined;
    return () => (cached ??= planInput());
  }

  /**
   * New bounds of an expense may not leave out an occurrence that booked lines are linked to: their lines would
   * lose their meaning, as with deleting it.
   */
  function assertBoundsKeepLinks(
    target: Db | Tx,
    id: number,
    bounds: { from: string | null; until: string | null },
    path = "",
  ) {
    const days = boundsOf(bounds);
    const outside = target
      .select({ kind: bookedLine.planKind, date: bookedLine.planDate })
      .from(bookedLine)
      .where(
        and(
          eq(bookedLine.planExpenseId, id),
          inArray(bookedLine.planKind, ["expense", "refund"]),
        ),
      )
      .all()
      .filter((row) => row.date !== null && !withinBounds(parseDay(row.date), days));
    if (outside.length) {
      const dates = [...new Set(outside.map((row) => `${row.date} (${row.kind})`))].sort().join(", ");
      throw new HttpError(
        409,
        `${path}Expense ${id} has booked lines linked to ${dates}, outside ${boundsLabel(bounds)}; widen the bounds or rebook those lines`,
      );
    }
  }

  /** A booked line linked to one of `values`, or undefined: such an item can't go, its lines would lose their meaning. */
  function linkedLine(
    target: Db | Tx,
    column: typeof bookedLine.planIncomeId | typeof bookedLine.planExpenseId | typeof bookedLine.planTransfer,
    values: (number | string)[],
  ) {
    if (!values.length) return undefined;
    return target.select({ value: column, key: bookedLine.key }).from(bookedLine).where(inArray(column, values)).get();
  }

  /**
   * `removeIncomes`, `removeExpenses` and `removePots` are the only way these items are deleted: on their own, with
   * their scenario or by `replaceConfig`. They return how many there were. Incomes: 409 while booked lines are linked
   * to one or a transfer of `value` takes its amount from one.
   */
  function removeIncomes(tx: Tx, ids: number[], value: Settings = getSettings()): number {
    if (!ids.length) return 0;
    const taken = linkedIncomeIds(value).find((id) => ids.includes(id));
    if (taken !== undefined) throw new HttpError(409, `Income ${taken} is linked to a transfer; change that transfer first`);
    const line = linkedLine(tx, bookedLine.planIncomeId, ids);
    if (line) {
      throw new HttpError(409, `Income ${line.value} has booked lines linked to it; deactivate it instead or rebook ${line.key}`);
    }
    return tx.delete(income).where(inArray(income.id, ids)).returning({ id: income.id }).all().length;
  }

  /** 409 while booked lines are linked to one. */
  function removeExpenses(tx: Tx, ids: number[]): number {
    if (!ids.length) return 0;
    const line = linkedLine(tx, bookedLine.planExpenseId, ids);
    if (line) {
      throw new HttpError(409, `Expense ${line.value} has booked lines linked to it; deactivate it instead or rebook ${line.key}`);
    }
    return tx.delete(expense).where(inArray(expense.id, ids)).returning({ id: expense.id }).all().length;
  }

  /** Their spendings stay, without pot. 409 when one has top-ups: those are real money on the buffer account. */
  function removePots(tx: Tx, ids: number[], path = ""): number {
    if (!ids.length) return 0;
    const topUp = tx.select({ potId: potTopUp.potId }).from(potTopUp).where(inArray(potTopUp.potId, ids)).get();
    if (topUp) throw new HttpError(409, `${path}pot ${topUp.potId} has top-ups; delete them first`);
    tx.update(spending).set({ potId: null }).where(inArray(spending.potId, ids)).run();
    tx.update(debt).set({ potId: null }).where(inArray(debt.potId, ids)).run();
    return tx.delete(pot).where(inArray(pot.id, ids)).returning({ id: pot.id }).all().length;
  }

  /** Booked lines link a transfer by name: one that `next` drops can't have any. */
  function assertDroppedTransfers(target: Db | Tx, next: Settings) {
    const line = linkedLine(target, bookedLine.planTransfer, droppedTransfers(next));
    if (line) {
      throw new HttpError(
        409,
        `Transfer "${line.value}" has booked lines linked to it by name; keep the name or rebook ${line.key}`,
      );
    }
  }

  /** Transfers in the settings now that `next` no longer has. */
  const droppedTransfers = (next: Settings) =>
    getSettings()
      .transfers.map((transfer) => transfer.name)
      .filter(
        (name) => !next.transfers.some((transfer) => transfer.name === name),
      );

  return {
    listCategories(): CategoryDto[] {
      return db
        .select()
        .from(category)
        .orderBy(sql`${category.name} collate nocase`)
        .all()
        .map(categoryDto);
    },
    createCategory(input: CategoryCreate): CategoryDto {
      try {
        const row = db
          .insert(category)
          .values({ name: input.name, excluded: input.excluded ?? false })
          .returning()
          .get();
        return categoryDto(row);
      } catch (error) {
        conflict(error, `Category "${input.name}" already exists`);
      }
    },
    updateCategory(id: number, patch: CategoryPatch): CategoryDto {
      if (patch.name === undefined && patch.excluded === undefined) {
        const row = db.select().from(category).where(eq(category.id, id)).get();
        return row ? categoryDto(row) : notFound("Category", id);
      }
      try {
        const row = db
          .update(category)
          .set(patch)
          .where(eq(category.id, id))
          .returning()
          .get();
        return row ? categoryDto(row) : notFound("Category", id);
      } catch (error) {
        conflict(error, `Category "${patch.name}" already exists`);
      }
    },
    /** Spendings and counterparties keep existing, without category. */
    deleteCategory(id: number): void {
      db.transaction((tx) => {
        tx.update(spending).set({ categoryId: null }).where(eq(spending.categoryId, id)).run();
        tx.update(debt).set({ categoryId: null }).where(eq(debt.categoryId, id)).run();
        tx.update(counterparty).set({ categoryId: null }).where(eq(counterparty.categoryId, id)).run();
        const row = tx.delete(category).where(eq(category.id, id)).returning().get();
        if (!row) notFound("Category", id);
      });
    },

    listOutings(): OutingDto[] {
      return db
        .select()
        .from(outing)
        .orderBy(sql`${outing.date} is null`, desc(outing.date), desc(outing.id))
        .all()
        .map(outingDto);
    },
    getOuting,
    createOuting(input: OutingCreate): OutingDto {
      const row = db
        .insert(outing)
        .values({ name: input.name, ...outingRange(input.date ?? null, input.endDate ?? null), note: input.note ?? null })
        .returning()
        .get();
      return outingDto(row);
    },
    /** `date` and `endDate` are checked merged with the stored row. */
    updateOuting(id: number, patch: OutingPatch): OutingDto {
      const values = { ...patch };
      if (patch.date !== undefined || patch.endDate !== undefined) {
        const current = getOuting(id);
        Object.assign(
          values,
          outingRange(
            patch.date === undefined ? current.date : patch.date,
            patch.endDate === undefined ? current.endDate : patch.endDate,
          ),
        );
      }
      const row = db.update(outing).set(values).where(eq(outing.id, id)).returning().get();
      return row ? outingDto(row) : notFound("Outing", id);
    },
    /** Its spendings stay, without outing. */
    deleteOuting(id: number): void {
      db.transaction((tx) => {
        tx.update(spending).set({ outingId: null }).where(eq(spending.outingId, id)).run();
        tx.update(debt).set({ outingId: null }).where(eq(debt.outingId, id)).run();
        const row = tx.delete(outing).where(eq(outing.id, id)).returning().get();
        if (!row) notFound("Outing", id);
      });
    },

    listCounterparties(): CounterpartyDto[] {
      const aliases = db.select().from(counterpartyAlias).orderBy(asc(counterpartyAlias.id)).all();
      return db
        .select()
        .from(counterparty)
        .orderBy(sql`${counterparty.name} collate nocase`)
        .all()
        .map((row) => counterpartyDto(row, aliases));
    },
    getCounterparty,
    createCounterparty(input: CounterpartyCreate): CounterpartyDto {
      assertRefs(input);
      const id = db.transaction((tx) => {
        const row = tx
          .insert(counterparty)
          .values({
            name: input.name,
            categoryId: input.categoryId ?? null,
            handling: input.handling ?? "ask",
            note: input.note ?? null,
          })
          .returning()
          .get();
        setAliases(tx, row.id, "iban", input.ibans ?? []);
        setAliases(tx, row.id, "name", input.names ?? []);
        return row.id;
      });
      return getCounterparty(id);
    },
    updateCounterparty(id: number, patch: CounterpartyPatch): CounterpartyDto {
      assertRefs(patch);
      const { ibans, names, ...fields } = patch;
      db.transaction((tx) => {
        const row = Object.keys(fields).length
          ? tx.update(counterparty).set(fields).where(eq(counterparty.id, id)).returning().get()
          : tx.select().from(counterparty).where(eq(counterparty.id, id)).get();
        if (!row) notFound("Counterparty", id);
        setAliases(tx, id, "iban", ibans);
        setAliases(tx, id, "name", names);
      });
      return getCounterparty(id);
    },
    /** Its spendings and one-off incomes stay, without counterparty. */
    deleteCounterparty(id: number): void {
      db.transaction((tx) => {
        tx.update(spending).set({ counterpartyId: null }).where(eq(spending.counterpartyId, id)).run();
        tx.update(oneOffIncome).set({ counterpartyId: null }).where(eq(oneOffIncome.counterpartyId, id)).run();
        tx.delete(counterpartyAlias).where(eq(counterpartyAlias.counterpartyId, id)).run();
        const row = tx.delete(counterparty).where(eq(counterparty.id, id)).returning().get();
        if (!row) notFound("Counterparty", id);
      });
    },

    /** Newest first; within a day by time, unknown time last. */
    listSpendings(filter: SpendingFilter = {}): SpendingDto[] {
      const rows = db
        .select()
        .from(spending)
        .where(
          and(
            filter.from ? gte(spending.date, filter.from) : undefined,
            filter.to ? lte(spending.date, filter.to) : undefined,
            filter.categoryId ? eq(spending.categoryId, filter.categoryId) : undefined,
            filter.outingId ? eq(spending.outingId, filter.outingId) : undefined,
            filter.counterpartyId ? eq(spending.counterpartyId, filter.counterpartyId) : undefined,
            filter.potId ? eq(spending.potId, filter.potId) : undefined,
            filter.cash === undefined ? undefined : eq(spending.cash, filter.cash),
          ),
        )
        .orderBy(desc(spending.date), sql`${spending.time} is null`, desc(spending.time), desc(spending.id))
        .all();
      return (filter.withoutPot ? withoutPot(rows, getSettings().potsFrom ?? null) : rows).map(spendingDto);
    },
    getSpending,
    /** Without a categoryId the counterparty's default category is used. */
    createSpending(input: SpendingCreate, today: Day): SpendingDto {
      return db.transaction((tx) => insertSpending(tx, input, today));
    },
    updateSpending(id: number, patch: SpendingPatch): SpendingDto {
      assertRefs(patch);
      const row = db.update(spending).set(spendingValues(patch)).where(eq(spending.id, id)).returning().get();
      return row ? spendingDto(row) : notFound("Spending", id);
    },
    /** Its statement lines count as not booked again, the debts it settled as open. */
    deleteSpending(id: number): void {
      db.transaction((tx) => {
        reopenDebts(tx, [id]);
        const freed = tx.delete(bookedLine).where(eq(bookedLine.spendingId, id)).returning().all().length;
        const row = tx.delete(spending).where(eq(spending.id, id)).returning().get();
        if (!row) notFound("Spending", id);
        log.info("spending deleted", { id, freedLines: freed });
      });
    },

    /** Open ones first, then newest first. */
    listDebts(filter: DebtFilter = {}): DebtDto[] {
      return db
        .select()
        .from(debt)
        .where(
          and(
            filter.open === undefined ? undefined : filter.open ? isNull(debt.spendingId) : isNotNull(debt.spendingId),
            filter.potId ? eq(debt.potId, filter.potId) : undefined,
            filter.spendingId ? eq(debt.spendingId, filter.spendingId) : undefined,
          ),
        )
        .orderBy(sql`${debt.spendingId} is not null`, desc(debt.date), desc(debt.id))
        .all()
        .map(debtDto);
    },
    getDebt,
    createDebt(input: DebtCreate, today: Day): DebtDto {
      assertRefs(input);
      const date = input.date ?? isoDay(today);
      assertDebtDate(date, today);
      const row = db
        .insert(debt)
        .values({
          date,
          amount: toCents(input.amount),
          description: input.description,
          creditor: input.creditor ?? null,
          categoryId: input.categoryId ?? null,
          outingId: input.outingId ?? null,
          potId: input.potId ?? null,
          note: input.note ?? null,
        })
        .returning()
        .get();
      log.info("debt created", { id: row.id });
      return debtDto(row);
    },
    /** `spendingId` settles it with an existing spending, null opens it again. */
    updateDebt(id: number, patch: DebtPatch, today: Day): DebtDto {
      const current = getDebt(id);
      assertRefs(patch);
      if (patch.date !== undefined) assertDebtDate(patch.date, today);
      if (patch.spendingId != null && !db.select({ id: spending.id }).from(spending).where(eq(spending.id, patch.spendingId)).get()) {
        throw new HttpError(400, `spendingId: spending ${patch.spendingId} does not exist`);
      }
      if (Object.keys(patch).length === 0) return current;
      const row = db
        .update(debt)
        .set({ ...patch, amount: patch.amount === undefined ? undefined : toCents(patch.amount) })
        .where(eq(debt.id, id))
        .returning()
        .get();
      if (patch.spendingId !== undefined) log.info("debt settlement changed", { id, spendingId: patch.spendingId });
      return debtDto(row);
    },
    /** The spending that settled it stays. */
    deleteDebt(id: number): void {
      const row = db.delete(debt).where(eq(debt.id, id)).returning({ id: debt.id }).get();
      if (!row) notFound("Debt", id);
      log.info("debt deleted", { id });
    },

    /** Newest first; within a day by time, unknown time last. */
    listOneOffIncomes(filter: OneOffIncomeFilter = {}): OneOffIncomeDto[] {
      return db
        .select()
        .from(oneOffIncome)
        .where(
          and(
            filter.from ? gte(oneOffIncome.date, filter.from) : undefined,
            filter.to ? lte(oneOffIncome.date, filter.to) : undefined,
            filter.counterpartyId ? eq(oneOffIncome.counterpartyId, filter.counterpartyId) : undefined,
          ),
        )
        .orderBy(
          desc(oneOffIncome.date),
          sql`${oneOffIncome.time} is null`,
          desc(oneOffIncome.time),
          desc(oneOffIncome.id),
        )
        .all()
        .map(oneOffIncomeDto);
    },
    getOneOffIncome,
    createOneOffIncome(input: OneOffIncomeCreate, today: Day): OneOffIncomeDto {
      return insertOneOffIncome(db, input, today);
    },
    updateOneOffIncome(id: number, patch: OneOffIncomePatch): OneOffIncomeDto {
      assertRefs(patch);
      const row = db
        .update(oneOffIncome)
        .set(oneOffIncomeValues(patch))
        .where(eq(oneOffIncome.id, id))
        .returning()
        .get();
      return row ? oneOffIncomeDto(row) : notFound("One-off income", id);
    },
    /** Its statement lines count as not booked again. */
    deleteOneOffIncome(id: number): void {
      db.transaction((tx) => {
        const freed = tx.delete(bookedLine).where(eq(bookedLine.oneOffIncomeId, id)).returning().all().length;
        const row = tx.delete(oneOffIncome).where(eq(oneOffIncome.id, id)).returning().get();
        if (!row) notFound("One-off income", id);
        log.info("one-off income deleted", { id, freedLines: freed });
      });
    },

    listBookedLines(filter: BookedLineFilter = {}): BookedLineDto[] {
      return db
        .select()
        .from(bookedLine)
        .where(
          and(
            filter.from ? gte(bookedLine.date, filter.from) : undefined,
            filter.to ? lte(bookedLine.date, filter.to) : undefined,
            filter.spendingId === undefined ? undefined : eq(bookedLine.spendingId, filter.spendingId),
            filter.incomeId === undefined ? undefined : eq(bookedLine.planIncomeId, filter.incomeId),
            filter.expenseId === undefined ? undefined : eq(bookedLine.planExpenseId, filter.expenseId),
            filter.transfer === undefined ? undefined : eq(bookedLine.planTransfer, filter.transfer),
          ),
        )
        .orderBy(asc(bookedLine.date), asc(bookedLine.key))
        .all()
        .map(bookedLineDto);
    },
    /**
     * All or nothing: an already booked line is a 409 and nothing is saved. Returns the created spending,
     * one-off income or savings transfer per booking (null for a plan item).
     */
    book(items: Booking[], today: Day): Booked[] {
      const keys = items.flatMap((item) => item.lines.map((line) => line.key));
      const booked = db
        .select({ key: bookedLine.key })
        .from(bookedLine)
        .where(inArray(bookedLine.key, keys))
        .all();
      if (booked.length > 0) {
        throw new HttpError(409, `Al geboekt: ${booked.map((row) => row.key).join("; ")}`);
      }
      const input = lazyPlanInput();
      const prepared = items.map((item, index) =>
        prepareBooking(item, `[${index}]`, input),
      );
      const result = db.transaction((tx) =>
        prepared.map((item) => insertBooking(tx, item, today)),
      );
      log.info("lines booked", { lines: keys.length, to: bookedTargets(linesByKey(keys)) });
      return result;
    },
    /**
     * Book lines anew, atomically: their current booking goes (its spending, one-off income, savings transfer, buffer
     * withdrawal, cash movement or pot top-up is deleted; 400 when another line not in `keys` belongs to it too) and `booking` is made from the lines'
     * saved key, date and amount, in the order of `keys`. Debts the old spending settled are open again unless `booking`
     * settles them (`debtIds`).
     */
    rebook(input: Rebook, today: Day): Booked {
      const before = bookedTargets(linesByKey(input.keys));
      const result = db.transaction((tx) => {
        const rows = tx
          .select()
          .from(bookedLine)
          .where(inArray(bookedLine.key, input.keys))
          .all();
        const byKey = new Map(rows.map((row) => [row.key, row]));
        const missing = input.keys.filter((key) => !byKey.has(key));
        if (missing.length)
          throw new HttpError(400, `keys: not booked: ${missing.join("; ")}`);
        const owners = [
          { field: "spendingId", table: spending, label: "spending" },
          {
            field: "oneOffIncomeId",
            table: oneOffIncome,
            label: "one-off income",
          },
          {
            field: "savingsTransferId",
            table: savingsTransfer,
            label: "savings transfer",
          },
          { field: "bufferWithdrawalId", table: bufferWithdrawal, label: "buffer withdrawal" },
          { field: "cashMovementId", table: cashMovement, label: "cash movement" },
          { field: "potTopUpId", table: potTopUp, label: "pot top-up" },
        ] as const;
        for (const { field, table, label } of owners) {
          const column = bookedLine[field];
          const ids = [...new Set(rows.flatMap((row) => row[field] ?? []))];
          if (!ids.length) continue;
          const other = tx
            .select({ key: bookedLine.key, id: column })
            .from(bookedLine)
            .where(
              and(inArray(column, ids), notInArray(bookedLine.key, input.keys)),
            )
            .get();
          if (other) {
            throw new HttpError(
              400,
              `keys: line ${other.key} also belongs to ${label} ${other.id}; add its key too`,
            );
          }
          if (field === "spendingId") reopenDebts(tx, ids);
          tx.delete(bookedLine).where(inArray(column, ids)).run();
          tx.delete(table).where(inArray(table.id, ids)).run();
        }
        tx.delete(bookedLine).where(inArray(bookedLine.key, input.keys)).run();
        const lines = input.keys.map((key) => {
          const row = byKey.get(key)!;
          return { key, date: row.date, amount: toEuros(row.amount) };
        });
        const item = prepareBooking(
          { ...input.booking, lines },
          "booking",
          lazyPlanInput(),
        );
        return insertBooking(tx, item, today);
      });
      log.info("lines rebooked", { lines: input.keys.length, from: before, to: bookedTargets(linesByKey(input.keys)) });
      return result;
    },
    /** Skipped lines (old bookings): they count nowhere. */
    countSkippedLines(): number {
      return db
        .select({ count: sql<number>`count(*)` })
        .from(bookedLine)
        .where(isNotNull(bookedLine.skipReason))
        .get()!.count;
    },
    /** Unbook a skipped or plan-linked line; lines of a spending, one-off income or savings transfer go with it. */
    deleteBookedLine(key: string): void {
      const row = db.select().from(bookedLine).where(eq(bookedLine.key, key)).get();
      if (!row) throw new HttpError(404, "Line not booked");
      if (row.spendingId !== null) {
        throw new HttpError(409, `Line belongs to spending ${row.spendingId}; delete that spending instead`);
      }
      if (row.oneOffIncomeId !== null) {
        throw new HttpError(
          409,
          `Line belongs to one-off income ${row.oneOffIncomeId}; delete that one-off income instead`,
        );
      }
      if (row.savingsTransferId !== null) {
        throw new HttpError(409, `Line belongs to savings transfer ${row.savingsTransferId}; delete that transfer instead`);
      }
      if (row.bufferWithdrawalId !== null) {
        throw new HttpError(
          409,
          `Line belongs to buffer withdrawal ${row.bufferWithdrawalId}; delete that withdrawal instead`,
        );
      }
      if (row.cashMovementId !== null) {
        throw new HttpError(409, `Line belongs to cash movement ${row.cashMovementId}; delete that movement instead`);
      }
      if (row.potTopUpId !== null) {
        throw new HttpError(409, `Line belongs to pot top-up ${row.potTopUpId}; delete that top-up instead`);
      }
      db.delete(bookedLine).where(eq(bookedLine.key, key)).run();
      log.info("line unbooked", { date: row.date, from: bookedTargets([row]) });
    },

    listIncomes(): IncomeDto[] {
      return db.select().from(income).orderBy(asc(income.name)).all().map(incomeDto);
    },
    getIncome,
    createIncome(input: IncomeCreate): IncomeDto {
      assertScenarios(input.scenarioIds);
      return db.transaction((tx) => {
        const row = tx
          .insert(income)
          .values({
            ...incomeValues(input),
            name: input.name,
            amounts: createdAmounts(input.amounts, input.amount),
            cycle: input.cycle,
          })
          .returning()
          .get();
        if (row.main) tx.update(income).set({ main: false }).where(ne(income.id, row.id)).run();
        return incomeDto(row);
      });
    },
    updateIncome(id: number, patch: IncomePatch, today: Day): IncomeDto {
      assertScenarios(patch.scenarioIds);
      return db.transaction((tx) => {
        const amounts = patchedAmounts(
          patch,
          patch.amount,
          () => tx.select({ amounts: income.amounts }).from(income).where(eq(income.id, id)).get()?.amounts ?? notFound("Income", id),
          today,
        );
        logAmountChange("income", id, patch);
        const row = tx.update(income).set(incomeValues(patch, amounts)).where(eq(income.id, id)).returning().get();
        if (!row) notFound("Income", id);
        if (patch.main) tx.update(income).set({ main: false }).where(ne(income.id, id)).run();
        return incomeDto(row);
      });
    },
    deleteIncome(id: number): void {
      db.transaction((tx) => {
        if (!removeIncomes(tx, [id])) notFound("Income", id);
      });
      log.info("income deleted", { id });
    },

    listExpenses(): ExpenseDto[] {
      return db.select().from(expense).orderBy(asc(expense.name)).all().map(expenseDto);
    },
    getExpense,
    createExpense(input: ExpenseCreate): ExpenseDto {
      assertScenarios(input.scenarioIds);
      const row = db
        .insert(expense)
        .values({
          ...expenseValues(input),
          name: input.name,
          amounts: createdAmounts(input.amounts, input.amount),
          cycle: input.cycle,
          account: input.account,
        })
        .returning()
        .get();
      return expenseDto(row);
    },
    updateExpense(id: number, patch: ExpensePatch, today: Day): ExpenseDto {
      assertScenarios(patch.scenarioIds);
      if (patch.from !== undefined || patch.until !== undefined) {
        const current = getExpense(id);
        const bounds = { from: patch.from ?? null, until: patch.until ?? null };
        if (patch.from === undefined) bounds.from = current.from;
        if (patch.until === undefined) bounds.until = current.until;
        if (bounds.from !== null && bounds.until !== null && bounds.from > bounds.until) {
          throw new HttpError(400, `until: ${bounds.until} is before from ${bounds.from}`);
        }
        assertBoundsKeepLinks(db, id, bounds);
      }
      const amounts = patchedAmounts(
        patch,
        patch.amount,
        () => db.select({ amounts: expense.amounts }).from(expense).where(eq(expense.id, id)).get()?.amounts ?? notFound("Expense", id),
        today,
      );
      logAmountChange("expense", id, patch);
      const row = db.update(expense).set(expenseValues(patch, amounts)).where(eq(expense.id, id)).returning().get();
      return row ? expenseDto(row) : notFound("Expense", id);
    },
    deleteExpense(id: number): void {
      db.transaction((tx) => {
        if (!removeExpenses(tx, [id])) notFound("Expense", id);
      });
      log.info("expense deleted", { id });
    },

    listScenarios,
    realScenarioId,
    createScenario(input: ScenarioCreate): ScenarioDto {
      try {
        const created = db.transaction((tx) => {
          if (input.real) tx.update(scenario).set({ real: false }).run();
          return tx
            .insert(scenario)
            .values({ name: input.name, real: input.real ?? false, startDate: input.startDate ?? null })
            .returning(scenarioColumns)
            .get();
        });
        log.info("scenario created", { id: created.id, real: created.real, hasStartDate: created.startDate !== null });
        return created;
      } catch (error) {
        conflict(error, `Scenario "${input.name}" already exists`);
      }
    },
    updateScenario(id: number, patch: ScenarioPatch): ScenarioDto {
      const current = listScenarios().find((row) => row.id === id) ?? notFound("Scenario", id);
      if (patch.real === false && current.real) {
        throw new HttpError(400, "real: make another scenario real instead");
      }
      try {
        return db.transaction((tx) => {
          if (patch.real && !current.real) tx.update(scenario).set({ real: false }).run();
          const row = tx
            .update(scenario)
            .set(patch)
            .where(eq(scenario.id, id))
            .returning(scenarioColumns)
            .get();
          if (!row) notFound("Scenario", id);
          log.info("scenario updated", { id, fields: Object.keys(patch), real: row.real, hasStartDate: row.startDate !== null });
          return row;
        });
      } catch (error) {
        conflict(error, `Scenario "${patch.name}" already exists`);
      }
    },
    /**
     * Not the real one. Items only in this scenario go with it, under the same rules as deleting them on their own;
     * others just lose it. 409 when a savings account is only in it: a real account doesn't go with a scenario.
     */
    deleteScenario(id: number): void {
      const current = listScenarios().find((row) => row.id === id) ?? notFound("Scenario", id);
      if (current.real) throw new HttpError(409, "The real scenario can't be deleted; make another one real first");
      const removed = db.transaction((tx) => {
        /** Takes the scenario off every item that has others too; returns the ids of those that don't. */
        const onlyHere = (table: typeof income | typeof expense | typeof pot | typeof savingsAccount): number[] =>
          tx
            .select({ id: table.id, scenarioIds: table.scenarioIds })
            .from(table)
            .all()
            .filter((row) => {
              if (!row.scenarioIds?.includes(id)) return false;
              const rest = row.scenarioIds.filter((value) => value !== id);
              if (rest.length === 0) return true;
              tx.update(table).set({ scenarioIds: rest }).where(eq(table.id, row.id)).run();
              return false;
            })
            .map((row) => row.id);
        const [account] = onlyHere(savingsAccount);
        if (account !== undefined) {
          throw new HttpError(409, `Savings account ${account} is only in this scenario; add it to another one first`);
        }
        const only = { incomes: onlyHere(income), expenses: onlyHere(expense), pots: onlyHere(pot) };
        try {
          removeIncomes(tx, only.incomes);
          removeExpenses(tx, only.expenses);
          removePots(tx, only.pots);
        } catch (error) {
          if (!(error instanceof HttpError)) throw error;
          throw new HttpError(error.status, `Only in this scenario, add it to another one first: ${error.message}`);
        }
        tx.delete(scenario).where(eq(scenario.id, id)).run();
        return only;
      });
      log.info("scenario deleted", { id, ...removed });
    },

    listPots(): PotDto[] {
      return db.select().from(pot).orderBy(sql`${pot.name} collate nocase`, asc(pot.id)).all().map(potDto);
    },
    getPot,
    createPot(input: PotCreate, today: Day): PotDto {
      assertScenarios(input.scenarioIds);
      const row = db
        .insert(pot)
        .values({
          ...potValues(input),
          name: input.name,
          kind: input.kind ?? "saving",
          amounts: createdAmounts(input.amounts, input.amountPerTerm),
          from: input.from ?? isoDay(today),
        })
        .returning()
        .get();
      log.info("pot created", { id: row.id, kind: row.kind });
      return potDto(row);
    },
    /** 409 when `kind` changes while spendings or top-ups are linked. */
    updatePot(id: number, patch: PotPatch, today: Day): PotDto {
      assertScenarios(patch.scenarioIds);
      if (patch.from !== undefined || patch.until !== undefined || patch.kind !== undefined) {
        const current = getPot(id);
        const from = patch.from ?? current.from;
        const until = patch.until === undefined ? current.until : patch.until;
        if (until !== null && from > until) throw new HttpError(400, `until: ${until} is before from ${from}`);
        assertKindChange(db, id, current.kind, patch.kind);
      }
      const amounts = patchedAmounts(
        patch,
        patch.amountPerTerm,
        () => db.select({ amounts: pot.amounts }).from(pot).where(eq(pot.id, id)).get()?.amounts ?? notFound("Pot", id),
        today,
      );
      logAmountChange("pot", id, patch);
      const row = db.update(pot).set(potValues(patch, amounts)).where(eq(pot.id, id)).returning().get();
      return row ? potDto(row) : notFound("Pot", id);
    },
    /** Its spendings stay, without pot: they count as normal spendings again. 409 with top-ups. */
    deletePot(id: number): void {
      db.transaction((tx) => {
        if (!removePots(tx, [id])) notFound("Pot", id);
      });
      log.info("pot deleted", { id });
    },
    /**
     * Every pot with what it has had and spent through `today`, and the buffer account: the saving pots together,
     * what is still to be withdrawn, its expected balance and the contribution per termijn of the real scenario's
     * active saving pots. Pot spendings count in the termijn and week of their `countingDate`; `selected` is the
     * termijn containing `day` (default today). Open debts count as spent, but not for the buffer account: their money
     * is still there.
     */
    potsSummary(today: Day, day: Day = today): PotsSummaryDto {
      const cycle = mainIncome(planInput().incomes)?.cycle;
      const termStart = periodAt(cycle, today).start;
      const selectedTerm = periodAt(cycle, day);
      const active = activePots();
      const contributing = new Set(active.map((row) => row.id));
      const dates = outingDates(db.select({ id: outing.id, date: outing.date }).from(outing).all());
      const spendings = db
        .select({
          potId: spending.potId,
          date: spending.date,
          outingId: spending.outingId,
          amount: spending.amount,
          cash: spending.cash,
        })
        .from(spending)
        .where(isNotNull(spending.potId))
        .all()
        .map((row) => ({
          potId: row.potId,
          date: row.date,
          day: parseDay(countingDate(row, dates)),
          paid: parseDay(row.date),
          amount: row.amount,
          cash: row.cash,
        }));
      const owed = db
        .select()
        .from(debt)
        .where(and(isNull(debt.spendingId), isNotNull(debt.potId)))
        .all()
        .map((row) => ({ potId: row.potId, day: parseDay(countingDate(row, dates)), paid: parseDay(row.date), amount: row.amount }));
      const spent = [...spendings, ...owed];
      const topUps = db
        .select({ potId: potTopUp.potId, date: potTopUp.date, amount: potTopUp.amount })
        .from(potTopUp)
        .all()
        .map((row) => ({ potId: row.potId, day: parseDay(row.date), amount: row.amount }));
      const term = (t: PotTerm) => ({
        start: isoDay(t.start),
        end: isoDay(t.end),
        contributed: toEuros(t.contributed),
        toppedUp: toEuros(t.toppedUp),
        spent: toEuros(t.spent),
        difference: toEuros(t.difference),
        balance: toEuros(t.balance),
        weeks: t.weeks.map((week) => ({
          start: isoDay(week.start),
          end: isoDay(week.end),
          budget: toEuros(week.budget),
          spent: toEuros(week.spent),
          difference: toEuros(week.difference),
          available: toEuros(week.available),
        })),
      });
      const rows = db.select().from(pot).orderBy(sql`${pot.name} collate nocase`, asc(pot.id)).all();
      const pots = rows.map((row) => {
        const input = potInput(row, contributing.has(row.id));
        const summary = potSummary(input, spent, cycle, today, topUps);
        return {
          ...potDto(row),
          amountPerTerm: toEuros(amountAt(planAmounts(row.amounts), termStart)),
          contributed: toEuros(summary.contributed),
          toppedUp: toEuros(summary.toppedUp),
          spent: toEuros(summary.spent),
          prepaid: toEuros(summary.prepaid),
          balance: toEuros(summary.balance),
          current: term(summary.current),
          selected: term(potTerm(input, spent, cycle, today, selectedTerm, topUps)),
          perTerm: summary.perTerm.map(term),
          averageSpentPerTerm:
            summary.averageSpentPerTerm === null ? null : Math.round(summary.averageSpentPerTerm) / 100,
        };
      });
      const withdrawals = db
        .select({ amount: bufferWithdrawal.amount })
        .from(bufferWithdrawal)
        .where(lte(bufferWithdrawal.date, isoDay(today)))
        .all();
      const latest = latestCheckpoint("buffer");
      const expected = latest ? reconcileAccount("buffer", null, today, today, today).expected : null;
      const saved = rows
        .filter((row) => row.kind === "saving")
        .reduce((total, row) => total + potBalance(potInput(row, contributing.has(row.id)), spendings, cycle, today, topUps), 0);
      // Cash pot spendings come off the pot but never left the current account: nothing to withdraw for them.
      const withdraw = toWithdraw(
        spendings.filter((row) => row.paid <= today && !row.cash),
        withdrawals,
        savingPotStarts(rows),
      );
      return {
        pots,
        buffer: {
          pots: toEuros(saved),
          toWithdraw: toEuros(withdraw),
          toTransfer: toEuros(bufferMissing({ pots: saved, toWithdraw: withdraw }, expected, today)),
          expected: expected === null ? null : toEuros(expected),
          balance: latest ? { amount: toEuros(latest.amount), date: latest.date, time: latest.time } : null,
          perTerm: toEuros(potsPerTerm(active.map((row) => potInput(row)), cycle, today)),
        },
      };
    },

    /**
     * Like with like: the termijn of `filter.date` (default today) so far against earlier termijnen up to the same day,
     * this calendar week against earlier weeks, for all spending (as Uitgaven counts it), the day-to-day part (without
     * saving pots) and per pot (every linked spending, history included), plus each pot's suggested amount.
     */
    trends(today: Day, filter: TrendsFilter = {}): TrendsDto {
      const cycle = mainIncome(planInput().incomes)?.cycle;
      const term = periodAt(cycle, filter.date === undefined ? today : parseDay(filter.date));
      const dates = outingDates(db.select({ id: outing.id, date: outing.date }).from(outing).all());
      const rows = db
        .select({
          date: spending.date,
          outingId: spending.outingId,
          categoryId: spending.categoryId,
          potId: spending.potId,
          amount: spending.amount,
        })
        .from(spending)
        .where(lte(spending.date, isoDay(today)))
        .all()
        .map((row) => ({ ...row, day: parseDay(countingDate(row, dates)) }));
      const pots = db.select().from(pot).orderBy(sql`${pot.name} collate nocase`, asc(pot.id)).all();
      const saving = savingPotStarts(pots);
      const firstDay = (items: TrendSpending[], from = Infinity) => Math.min(from, ...items.map((s) => s.day));
      const trendOf = (items: TrendSpending[], since: Day): TrendDto =>
        trendDto(trend(items, cycle, term, today, Number.isFinite(since) ? since : today, filter.terms, filter.weeks));
      const total = counted(rows, db.select({ id: category.id, excluded: category.excluded }).from(category).all());
      const daily = total.filter((row) => row.potId === null || !saving.has(row.potId));
      return {
        total: trendOf(total, firstDay(total)),
        daily: trendOf(daily, firstDay(daily)),
        pots: pots.map((row) => {
          const own = rows.filter((s) => s.potId === row.id);
          const since = firstDay(own, parseDay(row.from));
          const estimate = potEstimate(own, cycle, today, since);
          return {
            id: row.id,
            name: row.name,
            kind: row.kind,
            amountPerTerm: toEuros(amountAt(planAmounts(row.amounts), periodAt(cycle, today).start)),
            trend: trendOf(own, since),
            estimate: estimate && {
              basis: estimate.basis.map((t) => ({ start: isoDay(t.start), end: isoDay(t.end), spent: toEuros(t.spent) })),
              average: toEuros(Math.round(estimate.average)),
              suggested: toEuros(estimate.suggested),
              perWeek: toEuros(estimate.perWeek),
              from: isoDay(estimate.from),
            },
          };
        }),
      };
    },
    /**
     * Spendings without a pot matching every given filter (category, outing, payment date range) get `potId`; with
     * `apply: false` nothing changes. Earlier than the pot's `from` they are history (trend and estimate only).
     */
    assignPot(input: PotAssign): PotAssignResult {
      return db.transaction((tx) => {
        assertRefs({ potId: input.potId, categoryId: input.categoryId, outingId: input.outingId });
        const match = and(
          isNull(spending.potId),
          input.categoryId ? eq(spending.categoryId, input.categoryId) : undefined,
          input.outingId ? eq(spending.outingId, input.outingId) : undefined,
          input.from ? gte(spending.date, input.from) : undefined,
          input.to ? lte(spending.date, input.to) : undefined,
        );
        const rows = tx
          .select()
          .from(spending)
          .where(match)
          .orderBy(desc(spending.date), sql`${spending.time} is null`, desc(spending.time), desc(spending.id))
          .all();
        if (input.apply && rows.length > 0) {
          tx.update(spending)
            .set({ potId: input.potId })
            .where(inArray(spending.id, rows.map((row) => row.id)))
            .run();
          log.info("spendings assigned to pot", { potId: input.potId, count: rows.length });
        }
        return {
          potId: input.potId,
          applied: input.apply,
          count: rows.length,
          total: toEuros(rows.reduce((sum, row) => sum + row.amount, 0)),
          spendings: rows.map(spendingDto),
        };
      });
    },

    /** Newest first; within a day by time, unknown time last. */
    listPotTopUps(filter: PotTopUpFilter = {}): PotTopUpDto[] {
      return db
        .select()
        .from(potTopUp)
        .where(
          and(
            filter.potId ? eq(potTopUp.potId, filter.potId) : undefined,
            filter.from ? gte(potTopUp.date, filter.from) : undefined,
            filter.to ? lte(potTopUp.date, filter.to) : undefined,
          ),
        )
        .orderBy(desc(potTopUp.date), sql`${potTopUp.time} is null`, desc(potTopUp.time), desc(potTopUp.id))
        .all()
        .map(potTopUpDto);
    },
    getPotTopUp(id: number): PotTopUpDto {
      const row = db.select().from(potTopUp).where(eq(potTopUp.id, id)).get();
      return row ? potTopUpDto(row) : notFound("Pot top-up", id);
    },
    /** Only for a saving pot (400 otherwise); not in the future. */
    createPotTopUp(input: PotTopUpCreate, today: Day): PotTopUpDto {
      return insertPotTopUp(db, input, today);
    },
    /** Same rules as creating: a saving pot, not in the future. */
    updatePotTopUp(id: number, patch: PotTopUpPatch, today: Day): PotTopUpDto {
      if (patch.potId !== undefined) assertSavingPot(db, patch.potId);
      if (patch.date !== undefined && patch.date > isoDay(today)) {
        throw new HttpError(400, "date: a pot top-up can't be in the future");
      }
      const { amount, ...rest } = patch;
      const row = db
        .update(potTopUp)
        .set({ ...rest, ...(amount === undefined ? {} : { amount: toCents(amount) }) })
        .where(eq(potTopUp.id, id))
        .returning()
        .get();
      if (!row) notFound("Pot top-up", id);
      log.info("pot top-up updated", { id, potId: row.potId });
      return potTopUpDto(row);
    },
    /** Its statement lines count as not booked again. */
    deletePotTopUp(id: number): void {
      db.transaction((tx) => {
        const freed = tx.delete(bookedLine).where(eq(bookedLine.potTopUpId, id)).returning().all().length;
        const row = tx.delete(potTopUp).where(eq(potTopUp.id, id)).returning().get();
        if (!row) notFound("Pot top-up", id);
        log.info("pot top-up deleted", { id, potId: row.potId, freedLines: freed });
      });
    },

    listBufferWithdrawals(filter: BufferWithdrawalFilter = {}): BufferWithdrawalDto[] {
      return db
        .select()
        .from(bufferWithdrawal)
        .where(
          and(
            filter.from ? gte(bufferWithdrawal.date, filter.from) : undefined,
            filter.to ? lte(bufferWithdrawal.date, filter.to) : undefined,
          ),
        )
        .orderBy(
          desc(bufferWithdrawal.date),
          sql`${bufferWithdrawal.time} is null`,
          desc(bufferWithdrawal.time),
          desc(bufferWithdrawal.id),
        )
        .all()
        .map(bufferWithdrawalDto);
    },
    createBufferWithdrawal(input: BufferWithdrawalCreate, today: Day): BufferWithdrawalDto {
      return insertBufferWithdrawal(db, input, today);
    },
    /** Its statement lines count as not booked again. */
    deleteBufferWithdrawal(id: number): void {
      db.transaction((tx) => {
        const freed = tx.delete(bookedLine).where(eq(bookedLine.bufferWithdrawalId, id)).returning().all().length;
        const row = tx.delete(bufferWithdrawal).where(eq(bufferWithdrawal.id, id)).returning().get();
        if (!row) notFound("Buffer withdrawal", id);
        log.info("buffer withdrawal deleted", { id, freedLines: freed });
      });
    },

    /**
     * Cash overview: the balance at the end of `today`, and every movement and cash spending in chronological order
     * with the running balance (euros). `any` is false without a single movement or cash spending.
     */
    cashSummary(today: Day): { any: boolean; balance: number; entries: CashEntry[] } {
      const movements = db.select().from(cashMovement).all();
      const spendings = db
        .select({ id: spending.id, date: spending.date, time: spending.time, amount: spending.amount, description: spending.description })
        .from(spending)
        .where(eq(spending.cash, true))
        .all();
      const entries = cashTimeline(movements, spendings).map((entry) => ({
        ...entry,
        amount: toEuros(entry.amount),
        change: toEuros(entry.change),
        balance: toEuros(entry.balance),
      }));
      return {
        any: entries.length > 0,
        balance: toEuros(cashBalanceAt(movements, spendings, { date: isoDay(today) })),
        entries,
      };
    },
    listCashMovements(filter: CashMovementFilter = {}): CashMovementDto[] {
      return db
        .select()
        .from(cashMovement)
        .where(
          and(
            filter.from ? gte(cashMovement.date, filter.from) : undefined,
            filter.to ? lte(cashMovement.date, filter.to) : undefined,
            filter.kind ? eq(cashMovement.kind, filter.kind) : undefined,
          ),
        )
        .orderBy(
          desc(cashMovement.date),
          sql`${cashMovement.time} is null`,
          desc(cashMovement.time),
          desc(cashMovement.id),
        )
        .all()
        .map(cashMovementDto);
    },
    createCashMovement(input: CashMovementCreate, today: Day): CashMovementDto {
      return insertCashMovement(db, input, today);
    },
    /** Its statement lines count as not booked again. */
    deleteCashMovement(id: number): void {
      db.transaction((tx) => {
        const freed = tx.delete(bookedLine).where(eq(bookedLine.cashMovementId, id)).returning().all().length;
        const row = tx.delete(cashMovement).where(eq(cashMovement.id, id)).returning().get();
        if (!row) notFound("Cash movement", id);
        log.info("cash movement deleted", { id, kind: row.kind, freedLines: freed });
      });
    },

    listSavingsAccounts(): SavingsAccountDto[] {
      return db
        .select()
        .from(savingsAccount)
        .orderBy(sql`${savingsAccount.name} collate nocase`)
        .all()
        .map(toSavingsAccountDto);
    },
    getSavingsAccount,
    /** With `balance`, its first checkpoint is saved too. */
    createSavingsAccount(input: SavingsAccountCreate, today: Day): SavingsAccountDto {
      assertScenarios(input.scenarioIds);
      if (input.balance) assertNotFuture(input.balance.date, today);
      const id = db.transaction((tx) => {
        let row: SavingsAccountRow;
        try {
          row = tx
          .insert(savingsAccount)
          .values({
            name: input.name,
            iban: input.iban ?? null,
            until: input.until ?? null,
            withdrawals: input.withdrawals ?? [],
            scenarioIds: input.scenarioIds ?? null,
            note: input.note ?? null,
          })
          .returning()
          .get();
        } catch (error) {
          conflict(error, "iban: another savings account has this IBAN");
        }
        if (input.balance) {
          tx.insert(balance)
            .values({
              account: "savings",
              savingsAccountId: row.id,
              date: input.balance.date,
              amount: toCents(input.balance.amount),
            })
            .run();
        }
        return row.id;
      });
      return getSavingsAccount(id);
    },
    updateSavingsAccount(id: number, patch: SavingsAccountPatch): SavingsAccountDto {
      assertScenarios(patch.scenarioIds);
      let row: SavingsAccountRow | undefined;
      try {
        row = Object.keys(patch).length
          ? db.update(savingsAccount).set(patch).where(eq(savingsAccount.id, id)).returning().get()
          : db.select().from(savingsAccount).where(eq(savingsAccount.id, id)).get();
      } catch (error) {
        conflict(error, "iban: another savings account has this IBAN");
      }
      if (!row) notFound("Savings account", id);
      return getSavingsAccount(id);
    },
    /** Its checkpoints and transfers go with it; the transfers' statement lines are freed. */
    deleteSavingsAccount(id: number): void {
      db.transaction((tx) => {
        tx.update(settings).set({ leftoverAccountId: null }).where(eq(settings.leftoverAccountId, id)).run();
        tx.delete(balance).where(eq(balance.savingsAccountId, id)).run();
        const transferIds = tx
          .select({ id: savingsTransfer.id })
          .from(savingsTransfer)
          .where(eq(savingsTransfer.savingsAccountId, id))
          .all()
          .map((r) => r.id);
        if (transferIds.length) tx.delete(bookedLine).where(inArray(bookedLine.savingsTransferId, transferIds)).run();
        tx.delete(savingsTransfer).where(eq(savingsTransfer.savingsAccountId, id)).run();
        const row = tx.delete(savingsAccount).where(eq(savingsAccount.id, id)).returning().get();
        if (!row) notFound("Savings account", id);
      });
    },

    listSavingsTransfers(filter: SavingsTransferFilter = {}): SavingsTransferDto[] {
      return db
        .select()
        .from(savingsTransfer)
        .where(
          and(
            filter.savingsAccountId ? eq(savingsTransfer.savingsAccountId, filter.savingsAccountId) : undefined,
            filter.from ? gte(savingsTransfer.date, filter.from) : undefined,
            filter.to ? lte(savingsTransfer.date, filter.to) : undefined,
          ),
        )
        .orderBy(...newestTransferFirst)
        .all()
        .map(savingsTransferDto);
    },
    createSavingsTransfer(input: SavingsTransferCreate, today: Day): SavingsTransferDto {
      resolveSavingsAccount(input.savingsAccountId, "savingsAccountId");
      return insertSavingsTransfer(db, input, today);
    },
    /** Its statement lines count as not booked again. */
    deleteSavingsTransfer(id: number): void {
      db.transaction((tx) => {
        const freed = tx.delete(bookedLine).where(eq(bookedLine.savingsTransferId, id)).returning().all().length;
        const row = tx.delete(savingsTransfer).where(eq(savingsTransfer.id, id)).returning().get();
        if (!row) notFound("Savings transfer", id);
        log.info("savings transfer deleted", { id, freedLines: freed });
      });
    },

    getSettings,

    putSettings(value: Settings): Settings {
      checkLinkedIncomes(
        value,
        new Set(
          db
            .select({ id: income.id })
            .from(income)
            .all()
            .map((r) => r.id),
        ),
      );
      assertDroppedTransfers(db, value);
      assertLeftoverAccount(db, value);
      writeSettings(db, value);
      return getSettings();
    },

    listBalances(filter: { account?: BalanceAccount; savingsAccountId?: number; limit?: number } = {}): BalanceDto[] {
      return db
        .select()
        .from(balance)
        .where(
          and(
            filter.account ? eq(balance.account, filter.account) : undefined,
            filter.savingsAccountId ? eq(balance.savingsAccountId, filter.savingsAccountId) : undefined,
          ),
        )
        .orderBy(...newestCheckpointFirst)
        .limit(filter.limit ?? 100)
        .all()
        .map(balanceDto);
    },
    /** Every checkpoint of every savings account (no limit), for their history. */
    listSavingsCheckpoints(): BalanceDto[] {
      return db.select().from(balance).where(eq(balance.account, "savings")).orderBy(...newestCheckpointFirst).all().map(balanceDto);
    },
    /** Not in the future: a checkpoint is a balance seen on the bank. */
    createBalance(input: BalanceCreate, today: Day): BalanceDto {
      const date = input.date ?? isoDay(today);
      assertNotFuture(date, today);
      if (input.savingsAccountId !== undefined) getSavingsAccount(input.savingsAccountId);
      const row = db
        .insert(balance)
        .values({
          account: input.account,
          savingsAccountId: input.savingsAccountId ?? null,
          amount: toCents(input.amount),
          date,
          time: input.time ?? null,
        })
        .returning()
        .get();
      return balanceDto(row);
    },
    deleteBalance(id: number): void {
      const row = db.delete(balance).where(eq(balance.id, id)).returning().get();
      if (!row) notFound("Balance", id);
    },
    reconcile: reconcileAccount,

    getConfig(): Config {
      return {
        settings: getSettings(),
        incomes: db.select().from(income).orderBy(asc(income.id)).all().map(incomeDto),
        expenses: db.select().from(expense).orderBy(asc(expense.id)).all().map(expenseDto),
        pots: db.select().from(pot).orderBy(asc(pot.id)).all().map(potDto),
      };
    },
    /** Replace every income, expense, pot (when given) and the settings in one transaction. */
    replaceConfig(config: Config, today: Day): void {
      const removed = db.transaction((tx) => {
        const knownIncomes = new Set(tx.select({ id: income.id }).from(income).all().map((r) => r.id));
        const knownExpenses = new Set(tx.select({ id: expense.id }).from(expense).all().map((r) => r.id));
        const potKinds = new Map(tx.select({ id: pot.id, kind: pot.kind }).from(pot).all().map((r) => [r.id, r.kind]));
        const knownPots = new Set(potKinds.keys());
        config.pots?.forEach((item, index) => {
          assertScenarios(item.scenarioIds, `pots[${index}].scenarioIds`);
          if (item.id !== undefined && !knownPots.has(item.id)) {
            throw new HttpError(400, `pots[${index}].id: pot ${item.id} does not exist`);
          }
          if (item.id !== undefined) assertKindChange(tx, item.id, potKinds.get(item.id)!, item.kind, `pots[${index}].kind`);
        });
        config.incomes.forEach((item, index) => {
          assertScenarios(item.scenarioIds, `incomes[${index}].scenarioIds`);
          if (item.id !== undefined && !knownIncomes.has(item.id)) {
            throw new HttpError(400, `incomes[${index}].id: income ${item.id} does not exist`);
          }
        });
        config.expenses.forEach((item, index) => {
          assertScenarios(item.scenarioIds, `expenses[${index}].scenarioIds`);
          if (item.id !== undefined && !knownExpenses.has(item.id)) {
            throw new HttpError(400, `expenses[${index}].id: expense ${item.id} does not exist`);
          }
          if (item.id !== undefined) {
            assertBoundsKeepLinks(
              tx,
              item.id,
              { from: item.from ?? null, until: item.until ?? null },
              `expenses[${index}]: `,
            );
          }
        });

        const dropped = (known: Iterable<number>, items: { id?: number }[]) => {
          const kept = new Set(items.map((item) => item.id));
          return [...known].filter((id) => !kept.has(id));
        };
        const removed = {
          incomes: dropped(knownIncomes, config.incomes),
          expenses: dropped(knownExpenses, config.expenses),
          pots: config.pots ? dropped(knownPots, config.pots) : [],
        };
        assertDroppedTransfers(tx, config.settings);
        removeIncomes(tx, removed.incomes, config.settings);
        removeExpenses(tx, removed.expenses);
        removePots(tx, removed.pots, "pots: ");

        for (const { id, ...item } of config.incomes) {
          const values = {
            name: item.name,
            amounts: createdAmounts(item.amounts, item.amount),
            cycle: item.cycle,
            main: item.main ?? false,
            active: item.active ?? true,
            scenarioIds: item.scenarioIds ?? null,
            note: item.note ?? null,
          };
          if (id === undefined) tx.insert(income).values(values).run();
          else tx.update(income).set(values).where(eq(income.id, id)).run();
        }
        for (const { id, ...item } of config.expenses) {
          const values = {
            name: item.name,
            amounts: createdAmounts(item.amounts, item.amount),
            cycle: item.cycle,
            account: item.account,
            from: item.from ?? null,
            until: item.until ?? null,
            active: item.active ?? true,
            scenarioIds: item.scenarioIds ?? null,
            note: item.note ?? null,
          };
          if (id === undefined) tx.insert(expense).values(values).run();
          else tx.update(expense).set(values).where(eq(expense.id, id)).run();
        }

        if (config.pots) {
          for (const { id, ...item } of config.pots) {
            const values = {
              name: item.name,
              // Omitted: an existing pot keeps its kind, a new one is saving.
              kind: item.kind ?? (id === undefined ? undefined : potKinds.get(id)) ?? "saving",
              amounts: createdAmounts(item.amounts, item.amountPerTerm),
              from: item.from ?? isoDay(today),
              until: item.until ?? null,
              active: item.active ?? true,
              scenarioIds: item.scenarioIds ?? null,
              note: item.note ?? null,
            };
            if (id === undefined) tx.insert(pot).values(values).run();
            else tx.update(pot).set(values).where(eq(pot.id, id)).run();
          }
        }

        assertLeftoverAccount(tx, config.settings, "settings.leftoverAccountId");
        writeSettings(tx, config.settings);
        return removed;
      });
      log.info("config replaced", { removed });
    },

    overview(today: Day, window = 31): Overview {
      const fixedBalance = latestBalance("fixed", today);
      const currentBalance = latestBalance("current", today);
      const input = planInput();
      const checkpoint = currentBalance && { day: parseDay(currentBalance.date), time: currentBalance.time };
      const { buffer } = this.potsSummary(today);
      const lines = planLines("current");
      const toPay = checkpoint ? refundedToPay(input, lines, checkpoint) : [];
      const toBuffer = checkpoint
        ? bufferMissing(
            { pots: toCents(buffer.pots), toWithdraw: toCents(buffer.toWithdraw) },
            buffer.expected === null ? null : toCents(buffer.expected),
            today,
            checkpoint,
          )
        : 0;
      const owed = currentBalance ? owedAt(currentBalance, today) : [];
      // A saving pot's debt comes back from the buffer once paid, so it doesn't lower free to spend.
      const savingStarts = savingPotStarts(db.select({ id: pot.id, kind: pot.kind, from: pot.from }).from(pot).all());
      const fromCurrent = owed.filter((row) => toWithdraw([row], [], savingStarts) === 0);
      log.debug("overview reserves", { owed: owed.map((row) => row.id), toPay: toPay.map((item) => item.expenseId), bufferShort: toBuffer > 0 });
      return buildOverview(input, today, {
        window,
        fixed: fixedBalance && { amount: fixedBalance.amount, date: parseDay(fixedBalance.date) },
        current: currentBalance && {
          amount: currentBalance.amount,
          date: parseDay(currentBalance.date),
          toWithdraw: toWithdrawAt(currentBalance),
          early: earlyIncomes(lines, parseDay(currentBalance.date)),
          toPay,
          owed: fromCurrent.map((row) => ({ debtId: row.id, name: row.description, day: parseDay(row.date), amount: row.amount })),
          reserves: reservesAt(currentBalance, today, owed),
          toBuffer,
          toFixed: checkpoint
            ? incomeTransferShortages(checkpoint.day)
                .filter((item) => item.account === "fixed")
                .reduce((total, item) => total + item.missing, 0)
            : 0,
        },
      });
    },
    /**
     * Cents of `leftover` (overview) an earlier termijn left on the current account: to move to savings, see
     * `leftoverToSave`. `toDivide`: what the plan leaves per termijn, cents.
     */
    leftoverToSave(today: Day, leftover: number, toDivide: number): number {
      const checkpoint = latestBalance("current", today);
      if (!checkpoint) return 0;
      const start = isoDay(periodAt(mainIncome(planInput().incomes)?.cycle, today).start);
      const total = (rows: { date: string; time: string | null; amount: number }[]) =>
        rows
          .filter((row) => row.date < checkpoint.date || checkpoint.time === null || row.time === null || row.time <= checkpoint.time)
          .reduce((sum, row) => sum + row.amount, 0);
      const withoutPot = db
        .select({ date: spending.date, time: spending.time, amount: spending.amount })
        .from(spending)
        .where(and(isNull(spending.potId), eq(spending.cash, false), gte(spending.date, start), lte(spending.date, checkpoint.date)))
        .all();
      const incomes = db
        .select({ date: oneOffIncome.date, time: oneOffIncome.time, amount: oneOffIncome.amount })
        .from(oneOffIncome)
        .where(and(gte(oneOffIncome.date, start), lte(oneOffIncome.date, checkpoint.date)))
        .all();
      const fromSavings = db
        .select({ date: savingsTransfer.date, time: savingsTransfer.time, amount: savingsTransfer.amount })
        .from(savingsTransfer)
        .where(and(gt(savingsTransfer.amount, 0), gte(savingsTransfer.date, start), lte(savingsTransfer.date, checkpoint.date)))
        .all();
      const owed = owedAt(checkpoint, today)
        .filter((row) => row.potId === null && row.date >= start)
        .reduce((sum, row) => sum + row.amount, 0);
      return leftoverToSave(leftover, { toDivide, extra: total(incomes) + total(fromSavings), withoutPot: total(withoutPot) + owed });
    },
    /** Cycle of the real scenario's main income, which sets the termijn (pay period); undefined = calendar months. */
    periodCycle(): Cycle | undefined {
      return mainIncome(planInput().incomes)?.cycle;
    },
    /** Income transfers that still miss money today; see `incomeTransferShortages`. */
    incomeTransferShortages(today: Day): IncomeTransferShortage[] {
      return incomeTransferShortages(today);
    },
    /** Resolved transfers in their saved order. */
    transfers(today: Day): TransferLine[] {
      return resolveTransfers(planInput(), today);
    },
  };
}

/** An income transfer that moved `moved` of the `received` income (cents) on or around its planned `day`. */
export interface IncomeTransferShortage {
  name: string;
  account: TransferLine["account"];
  day: Day;
  received: number;
  moved: number;
  missing: number;
}

export type Repository = ReturnType<typeof createRepository>;
