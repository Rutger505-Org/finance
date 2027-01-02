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
import { mainIncome, periodAt, type Period } from "@/lib/finance/period";
import {
  overspendings,
  potDate,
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
import { leftoverTerm, type LeftoverTerm } from "@/lib/finance/leftover-term";
import { potEstimate, trend, type Comparison, type Trend, type TrendSpending } from "@/lib/finance/trends";
import { logger } from "@/server/log";
import { HttpError } from "@/server/http-error";
import type { Db } from "@/server/db";
import { binary, byName, first, inOrder, isUniqueViolation, one, transactional } from "@/server/db/query";
import * as schema from "@/server/db/schema";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lte, ne, notInArray, sql } from "drizzle-orm";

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
async function patchedAmounts(
  patch: { amounts?: AmountsInput; amountFrom?: string },
  amount: number | undefined,
  current: () => Promise<StoredAmounts>,
  today: Day,
): Promise<StoredAmounts | undefined> {
  if (patch.amounts) return storedAmounts(patch.amounts);
  if (amount === undefined) return undefined;
  const from = patch.amountFrom ? parseDay(patch.amountFrom) : today;
  return storedPlanAmounts(changeFrom(planAmounts(await current()), from, toCents(amount)));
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
  paused: !contributing,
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

const within = (day: Day, period: Period) => day >= period.start && day <= period.end;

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

/** Unique constraint, e.g. a duplicate category name or IBAN. */
function conflict(error: unknown, message: string): never {
  if (isUniqueViolation(error)) throw new HttpError(409, message);
  throw error;
}

/** Upserts the settings row; `bufferIban` undefined keeps the saved one. */
async function writeSettings(db: Pick<Db, "insert">, value: Settings) {
  const set = {
    transfers: value.transfers.map((transfer) => ({ ...transfer, amount: normalizeTransferAmount(transfer.amount) })),
    ...(value.bufferIban === undefined ? {} : { bufferIban: value.bufferIban && normalizeIban(value.bufferIban) }),
    ...(value.potsFrom === undefined ? {} : { potsFrom: value.potsFrom }),
    ...(value.leftoverAccountId === undefined ? {} : { leftoverAccountId: value.leftoverAccountId }),
  };
  await db.insert(settings)
        .values({ id: 1, ...set })
        .onConflictDoUpdate({ target: settings.id, set });
}

export function createRepository(database: Db) {
  const db = transactional(database);

  async function getIncome(id: number): Promise<IncomeDto> {
    const row = await first(db.select().from(income).where(eq(income.id, id)));
    return row ? incomeDto(row) : notFound("Income", id);
  }

  async function getExpense(id: number): Promise<ExpenseDto> {
    const row = await first(db.select().from(expense).where(eq(expense.id, id)));
    return row ? expenseDto(row) : notFound("Expense", id);
  }

  async function getPot(id: number): Promise<PotDto> {
    const row = await first(db.select().from(pot).where(eq(pot.id, id)));
    return row ? potDto(row) : notFound("Pot", id);
  }

  async function getSettings(): Promise<Settings> {
    const row = await first(db.select().from(settings).where(eq(settings.id, 1)));
    return row
      ? { transfers: row.transfers, bufferIban: row.bufferIban, potsFrom: row.potsFrom, leftoverAccountId: row.leftoverAccountId }
      : defaultSettings;
  }

  /** 400 when the settings name a savings account for "Over" that doesn't exist. */
  async function assertLeftoverAccount(target: Db | Tx, value: Settings, path = "leftoverAccountId") {
    const accountId = value.leftoverAccountId;
    if (accountId === undefined || accountId === null) return;
    const row = await first(target.select({ id: savingsAccount.id }).from(savingsAccount).where(eq(savingsAccount.id, accountId)));
    if (!row) throw new HttpError(400, `${path}: savings account ${accountId} does not exist`);
  }

  /** What is linked to a pot: switching its kind would rewrite balances and "to withdraw" retroactively. */
  async function potLinks(target: Db | Tx, id: number): Promise<{ spendings: number; topUps: number }> {
    const count = async (table: typeof spending | typeof potTopUp) =>
      (await first(target
                .select({ count: sql<number>`count(*)`.mapWith(Number) })
                .from(table)
                .where(eq(table.potId, id))))!.count;
    return { spendings: await count(spending), topUps: await count(potTopUp) };
  }

  /** 409 when the kind changes while spendings or top-ups are linked. */
  async function assertKindChange(target: Db | Tx, id: number, current: PotKind, next: PotKind | undefined, path = "kind") {
    if (next === undefined || next === current) return;
    const links = await potLinks(target, id);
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

  async function realScenarioId(): Promise<number> {
    const row = await first(db.select({ id: scenario.id }).from(scenario).where(eq(scenario.real, true)));
    if (!row) throw new Error("No real scenario; the migration creates one");
    return row.id;
  }

  async function listScenarios(): Promise<ScenarioDto[]> {
    return await db
          .select(scenarioColumns)
          .from(scenario)
          .orderBy(desc(scenario.real), byName(scenario.name));
  }

  /** Scenario ids must exist (foreign keys can't check a JSON list). */
  async function assertScenarios(ids: number[] | null | undefined, path = "scenarioIds") {
    if (!ids) return;
    const known = new Set((await listScenarios()).map((row) => row.id));
    const missing = ids.filter((value) => !known.has(value));
    if (missing.length) throw new HttpError(400, `${path}: scenario ${missing.join(", ")} does not exist`);
  }

  /** Active pots of the real scenario, in cents. */
  async function activePots(scenarioId?: number) {
    const real = scenarioId ?? (await realScenarioId());
    return inScenario(await db.select().from(pot).where(eq(pot.active, true)).orderBy(asc(pot.id)), real);
  }

  /** Active incomes, expenses and pots of the real scenario, in cents. */
  async function planInput(): Promise<PlanInput> {
    const real = await realScenarioId();
    return {
      incomes: inScenario(
        await db.select().from(income).where(eq(income.active, true)).orderBy(asc(income.id)),
        real,
      ).map((row) => ({ ...row, amounts: planAmounts(row.amounts) })),
      expenses: inScenario(
        await db.select().from(expense).where(eq(expense.active, true)).orderBy(asc(expense.id)),
        real,
      ).map((row) => ({ ...row, amounts: planAmounts(row.amounts), ...boundsOf(row) })),
      transfers: (await getSettings()).transfers.map((transfer) => ({
        ...transfer,
        amount: planTransferAmount(transfer.amount),
      })),
      pots: (await activePots(real)).map((row) => potInput(row)),
    };
  }

  async function latestBalance(account: Account, onOrBefore: Day) {
    return await first(db
          .select()
          .from(balance)
          .where(and(eq(balance.account, account), lte(balance.date, isoDay(onOrBefore))))
          .orderBy(...newestCheckpointFirst)
          .limit(1));
  }

  async function latestCheckpoint(account: BalanceAccount, savingsAccountId?: number) {
    return await first(db
          .select()
          .from(balance)
          .where(
            and(
              eq(balance.account, account),
              savingsAccountId === undefined ? undefined : eq(balance.savingsAccountId, savingsAccountId),
            ),
          )
          .orderBy(...newestCheckpointFirst)
          .limit(1));
  }

  async function transfersOf(savingsAccountId: number) {
    return await db
          .select()
          .from(savingsTransfer)
          .where(eq(savingsTransfer.savingsAccountId, savingsAccountId))
          .orderBy(...newestTransferFirst);
  }

  async function toSavingsAccountDto(row: SavingsAccountRow): Promise<SavingsAccountDto> {
    return savingsAccountDto(row, await latestCheckpoint("savings", row.id), await transfersOf(row.id));
  }

  async function getSavingsAccount(id: number): Promise<SavingsAccountDto> {
    const row = await first(db.select().from(savingsAccount).where(eq(savingsAccount.id, id)));
    return row ? await toSavingsAccountDto(row) : notFound("Savings account", id);
  }

  /** By id, IBAN or name (case-insensitive); 400 when unknown or when the name isn't unique. */
  async function resolveSavingsAccount(ref: SavingsAccountRef, path = "account"): Promise<SavingsAccountRow> {
    const rows = await db.select().from(savingsAccount).orderBy(asc(savingsAccount.id));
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
  async function insertBufferWithdrawal(target: Db | Tx, input: BufferWithdrawalCreate, today: Day): Promise<BufferWithdrawalDto> {
    const date = input.date ?? isoDay(today);
    if (date > isoDay(today)) throw new HttpError(400, "date: a buffer withdrawal can't be in the future");
    const row = await one(target
          .insert(bufferWithdrawal)
          .values({
            date,
            time: input.time ?? null,
            amount: toCents(input.amount),
            description: input.description,
            note: input.note ?? null,
          })
          .returning());
    return bufferWithdrawalDto(row);
  }

  /** A cash movement is real: not in the future. */
  async function insertCashMovement(target: Db | Tx, input: CashMovementCreate, today: Day): Promise<CashMovementDto> {
    const date = input.date ?? isoDay(today);
    if (date > isoDay(today)) throw new HttpError(400, "date: a cash movement can't be in the future");
    const row = await one(target
          .insert(cashMovement)
          .values({
            date,
            time: input.time ?? null,
            amount: toCents(input.amount),
            kind: input.kind,
            description: input.description,
            note: input.note ?? null,
          })
          .returning());
    log.info("cash movement created", { id: row.id, kind: row.kind, date: row.date });
    return cashMovementDto(row);
  }

  /** Top-ups only go to saving pots (running pots move no money); 400 otherwise. */
  async function assertSavingPot(target: Db | Tx, potId: number, path = "potId") {
    const row = await first(target.select({ kind: pot.kind }).from(pot).where(eq(pot.id, potId)));
    if (!row) throw new HttpError(400, `${path}: pot ${potId} does not exist`);
    if (row.kind !== "saving") throw new HttpError(400, `${path}: pot ${potId} is a running pot; only saving pots get top-ups`);
  }

  /** A top-up is real money that moved: not in the future. */
  async function insertPotTopUp(target: Db | Tx, input: PotTopUpCreate, today: Day, path = "potId"): Promise<PotTopUpDto> {
    const date = input.date ?? isoDay(today);
    if (date > isoDay(today)) throw new HttpError(400, "date: a pot top-up can't be in the future");
    await assertSavingPot(target, input.potId, path);
    const row = await one(target
          .insert(potTopUp)
          .values({
            potId: input.potId,
            date,
            time: input.time ?? null,
            amount: toCents(input.amount),
            description: input.description,
            note: input.note ?? null,
          })
          .returning());
    log.info("pot top-up created", { id: row.id, potId: row.potId, date: row.date });
    return potTopUpDto(row);
  }

  /** A transfer is real money that moved: not in the future. */
  async function insertSavingsTransfer(target: Db | Tx, input: SavingsTransferCreate, today: Day): Promise<SavingsTransferDto> {
    const date = input.date ?? isoDay(today);
    if (date > isoDay(today)) throw new HttpError(400, "date: a savings transfer can't be in the future");
    const row = await one(target
          .insert(savingsTransfer)
          .values({
            savingsAccountId: input.savingsAccountId,
            date,
            time: input.time ?? null,
            amount: toCents(input.amount),
            description: input.description,
            note: input.note ?? null,
          })
          .returning());
    return savingsTransferDto(row);
  }

  function assertNotFuture(date: string, today: Day) {
    if (date > isoDay(today)) throw new HttpError(400, "date: a checkpoint can't be in the future");
  }

  function assertDebtDate(date: string, today: Day) {
    if (date > isoDay(today)) throw new HttpError(400, "date: a debt can't be in the future");
  }

  /** A clear 400 instead of the database's foreign key error. */
  async function assertRefs(refs: {
    categoryId?: number | null;
    outingId?: number | null;
    counterpartyId?: number | null;
    potId?: number | null;
  }) {
    const missing = async (table: typeof category | typeof outing | typeof counterparty | typeof pot, id: number) =>
      !await first(db.select({ id: table.id }).from(table).where(eq(table.id, id)));
    if (refs.categoryId != null && await missing(category, refs.categoryId)) {
      throw new HttpError(400, `categoryId: category ${refs.categoryId} does not exist`);
    }
    if (refs.outingId != null && await missing(outing, refs.outingId)) {
      throw new HttpError(400, `outingId: outing ${refs.outingId} does not exist`);
    }
    if (refs.counterpartyId != null && await missing(counterparty, refs.counterpartyId)) {
      throw new HttpError(400, `counterpartyId: counterparty ${refs.counterpartyId} does not exist`);
    }
    if (refs.potId != null && await missing(pot, refs.potId)) {
      throw new HttpError(400, `potId: pot ${refs.potId} does not exist`);
    }
  }

  async function getOuting(id: number): Promise<OutingDto> {
    const row = await first(db.select().from(outing).where(eq(outing.id, id)));
    return row ? outingDto(row) : notFound("Outing", id);
  }

  async function getCounterparty(id: number): Promise<CounterpartyDto> {
    const row = await first(db.select().from(counterparty).where(eq(counterparty.id, id)));
    if (!row) notFound("Counterparty", id);
    return counterpartyDto(row, await db.select().from(counterpartyAlias).where(eq(counterpartyAlias.counterpartyId, id)).orderBy(asc(counterpartyAlias.id)));
  }

  type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

  /** Without a categoryId the counterparty's default category is used. */
  async function insertSpending(target: Db | Tx, input: SpendingCreate, today: Day): Promise<SpendingDto> {
    await assertRefs(input);
    const categoryId =
      input.categoryId !== undefined
        ? input.categoryId
        : input.counterpartyId
          ? (await getCounterparty(input.counterpartyId)).categoryId
          : null;
    const row = await one(target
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
          .returning());
    if (input.debtIds?.length) await settleDebts(target, input.debtIds, row.id);
    return spendingDto(row);
  }

  /** 400 unless every debt exists and is open. */
  async function settleDebts(target: Db | Tx, ids: number[], spendingId: number) {
    for (const id of ids) {
      const row = await first(target.select({ spendingId: debt.spendingId }).from(debt).where(eq(debt.id, id)));
      if (!row) throw new HttpError(400, `debtIds: debt ${id} does not exist`);
      if (row.spendingId !== null) throw new HttpError(400, `debtIds: debt ${id} is already settled by spending ${row.spendingId}`);
      await target.update(debt).set({ spendingId }).where(eq(debt.id, id));
    }
    log.info("debts settled", { ids, spendingId });
  }

  /** Debts settled by spendings that go away are open again. */
  async function reopenDebts(tx: Tx, spendingIds: number[]) {
    const reopened = await tx.update(debt).set({ spendingId: null }).where(inArray(debt.spendingId, spendingIds)).returning({ id: debt.id });
    if (reopened.length) log.info("debts reopened", { ids: reopened.map((row) => row.id) });
  }

  /**
   * Debts that still have to come off a current-account checkpoint: open ones, and settled ones whose spending was paid
   * after it (their money is still in the balance). Paid with cash: it never will.
   */
  async function owedAt(checkpoint: { date: string; time: string | null }, today: Day): Promise<DebtRow[]> {
    return (await db
          .select({ debt, paid: { date: spending.date, time: spending.time, cash: spending.cash } })
          .from(debt)
          .leftJoin(spending, eq(spending.id, debt.spendingId))
          .where(lte(debt.date, isoDay(today)))
          .orderBy(asc(debt.date), asc(debt.id)))
      .filter(({ paid }) => paid === null || (!paid.cash && !inBalance(paid, checkpoint)))
      .map((row) => row.debt);
  }

  async function getDebt(id: number): Promise<DebtDto> {
    const row = await first(db.select().from(debt).where(eq(debt.id, id)));
    return row ? debtDto(row) : notFound("Debt", id);
  }

  async function insertOneOffIncome(target: Db | Tx, input: OneOffIncomeCreate, today: Day): Promise<OneOffIncomeDto> {
    await assertRefs(input);
    const row = await one(target
          .insert(oneOffIncome)
          .values({
            date: input.date ?? isoDay(today),
            time: input.time ?? null,
            amount: toCents(input.amount),
            description: input.description,
            counterpartyId: input.counterpartyId ?? null,
            note: input.note ?? null,
          })
          .returning());
    return oneOffIncomeDto(row);
  }

  async function getOneOffIncome(id: number): Promise<OneOffIncomeDto> {
    const row = await first(db.select().from(oneOffIncome).where(eq(oneOffIncome.id, id)));
    return row ? oneOffIncomeDto(row) : notFound("One-off income", id);
  }

  /** Replaces the aliases of one kind; an alias of another counterparty is a 409. */
  async function setAliases(tx: Tx, counterpartyId: number, kind: AliasRow["kind"], values: string[] | undefined) {
    if (values === undefined) return;
    await tx.delete(counterpartyAlias)
            .where(and(eq(counterpartyAlias.counterpartyId, counterpartyId), eq(counterpartyAlias.kind, kind)));
    for (const value of values) {
      const taken = await first(tx
              .select({ name: counterparty.name })
              .from(counterpartyAlias)
              .innerJoin(counterparty, eq(counterparty.id, counterpartyAlias.counterpartyId))
              .where(and(eq(counterpartyAlias.kind, kind), eq(counterpartyAlias.value, value))));
      if (taken) throw new HttpError(409, `${kind === "iban" ? "IBAN" : "Naam"} ${value} hoort al bij ${taken.name}`);
      await tx.insert(counterpartyAlias).values({ counterpartyId, kind, value });
    }
  }

  async function getSpending(id: number): Promise<SpendingDto> {
    const row = await first(db.select().from(spending).where(eq(spending.id, id)));
    return row ? spendingDto(row) : notFound("Spending", id);
  }

  /** "does not exist" or why it isn't in the plan. */
  async function notInPlan(
    table: typeof income | typeof expense,
    kind: string,
    id: number,
  ): Promise<string> {
    const row = await first(db
          .select({ id: table.id, active: table.active })
          .from(table)
          .where(eq(table.id, id)));
    if (!row) return `${kind} ${id} does not exist`;
    return row.active
      ? `${kind} ${id} is not in the real scenario`
      : `${kind} ${id} is inactive`;
  }

  /**
   * A plan link must point at an active item of the real scenario and at a real occurrence of it (the error lists
   * the nearest ones). Incomes and refunds are money in, expenses and transfers money out.
   */
  async function assertPlan(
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
            `${path}.incomeId: ${await notInPlan(income, "income", plan.incomeId)}`,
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
            `${path}.expenseId: ${await notInPlan(expense, "expense", plan.expenseId)}`,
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
    const linked = (await db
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
          ).orderBy(asc(bookedLine.date), asc(binary(bookedLine.key))))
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
  async function prepareBooking(
    item: Booking,
    path: string,
    input: () => Promise<PlanInput>,
  ): Promise<Prepared> {
    const prefixed = async (field: string, check: () => Promise<void>) => {
      try {
        await check();
      } catch (error) {
        if (error instanceof HttpError)
          throw new HttpError(error.status, `${path}.${field}${error.message}`);
        throw error;
      }
    };
    if ("skip" in item) throw new HttpError(400, `${path}.skip: ${skipGone}`);
    if ("spending" in item) {
      await prefixed("spending.", async () => await assertRefs(item.spending));
      return { lines: item.lines, spending: item.spending };
    }
    if ("income" in item) {
      await prefixed("income.", async () => await assertRefs(item.income));
      return { lines: item.lines, income: item.income };
    }
    if ("plan" in item) {
      await prefixed("", async () => await assertPlan(item.plan, item.lines, "plan", await input()));
      return { lines: item.lines, plan: item.plan };
    }
    if ("buffer" in item) return { lines: item.lines, buffer: prepareBuffer(item.buffer, item.lines, path) };
    if ("cash" in item) return { lines: item.lines, cash: prepareCash(item.cash, item.lines, path) };
    if ("potTopUp" in item) {
      await prefixed("potTopUp.", async () => await assertSavingPot(db, item.potTopUp.potId));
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
        savingsAccountId: (await resolveSavingsAccount(
          account,
          `${path}.savings.account`,
        )).id,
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

  async function insertBooking(tx: Tx, item: Prepared, today: Day): Promise<Booked> {
    const spent = item.spending
      ? await insertSpending(tx, item.spending, today)
      : null;
    const received = item.income
      ? await insertOneOffIncome(tx, item.income, today)
      : null;
    const transfer = item.savings
      ? await insertSavingsTransfer(tx, item.savings, today)
      : null;
    const withdrawal = item.buffer ? await insertBufferWithdrawal(tx, item.buffer, today) : null;
    const cash = item.cash ? await insertCashMovement(tx, item.cash, today) : null;
    const topUp = item.potTopUp ? await insertPotTopUp(tx, item.potTopUp, today) : null;
    for (const line of item.lines) {
      await tx.insert(bookedLine)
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
                });
    }
    return spent ?? received ?? transfer ?? withdrawal ?? cash ?? topUp;
  }

  /** Every booked line linked to the plan, named after its item, for reconciling. */
  async function planLines(account: PlanAccount): Promise<PlanLine[]> {
    const incomeNames = new Map(
      (await db
                .select({ id: income.id, name: income.name })
                .from(income))
        .map((r) => [r.id, r.name]),
    );
    const expenseNames = new Map(
      (await db
                .select({ id: expense.id, name: expense.name })
                .from(expense))
        .map((r) => [r.id, r.name]),
    );
    return (await db
          .select()
          .from(bookedLine)
          .where(isNotNull(bookedLine.planKind)).orderBy(asc(bookedLine.date), asc(binary(bookedLine.key))))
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
  async function reconcileAccount(
    account: BalanceAccount,
    savingsAccountId: number | null,
    from: Day,
    until: Day,
    today: Day,
  ): Promise<Reconciliation> {
    const rows = await db
          .select()
          .from(balance)
          .where(
            and(
              eq(balance.account, account),
              savingsAccountId === null ? undefined : eq(balance.savingsAccountId, savingsAccountId),
            ),
          ).orderBy(asc(balance.id));
    const checkpoints = rows.map((row) => ({ id: row.id, day: parseDay(row.date), time: row.time, amount: row.amount }));
    const first = Math.min(from, ...checkpoints.map((checkpoint) => checkpoint.day));
    const after = first - 1;
    let changes: Change[];
    const transfers = await db
          .select({ transfer: savingsTransfer, account: savingsAccount.name })
          .from(savingsTransfer)
          .innerJoin(savingsAccount, eq(savingsAccount.id, savingsTransfer.savingsAccountId))
          .where(
            and(
              gte(savingsTransfer.date, isoDay(after + 1)),
              lte(savingsTransfer.date, isoDay(until)),
              account === "savings" ? eq(savingsTransfer.savingsAccountId, savingsAccountId ?? -1) : undefined,
            ),
          ).orderBy(asc(savingsTransfer.id));
    if (account === "savings") {
      const withdrawals = savingsAccountId === null ? [] : (await getSavingsAccount(savingsAccountId)).withdrawals;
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
        await planInput(),
        account,
        after,
        until,
        await planLines(account),
      );
      const withdrawals = await db
              .select()
              .from(bufferWithdrawal)
              .where(and(gte(bufferWithdrawal.date, isoDay(after + 1)), lte(bufferWithdrawal.date, isoDay(until)))).orderBy(asc(bufferWithdrawal.id));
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
        const topUps = await db
                  .select({ topUp: potTopUp, pot: pot.name })
                  .from(potTopUp)
                  .innerJoin(pot, eq(pot.id, potTopUp.potId))
                  .where(and(gte(potTopUp.date, isoDay(after + 1)), lte(potTopUp.date, isoDay(until)))).orderBy(asc(potTopUp.id));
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
        const rows = await db
                  .select()
                  .from(spending)
                  .where(
                    and(gte(spending.date, isoDay(after + 1)), lte(spending.date, isoDay(until)), eq(spending.cash, false)),
                  ).orderBy(asc(spending.id));
        for (const row of rows) {
          changes.push({ day: parseDay(row.date), time: row.time, name: row.description, amount: -row.amount, kind: "spending" });
        }
        const cashMovements = await db
                  .select()
                  .from(cashMovement)
                  .where(
                    and(
                      inArray(cashMovement.kind, ["withdrawal", "deposit"]),
                      gte(cashMovement.date, isoDay(after + 1)),
                      lte(cashMovement.date, isoDay(until)),
                    ),
                  ).orderBy(asc(cashMovement.id));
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
        const incomes = await db
                  .select()
                  .from(oneOffIncome)
                  .where(and(gte(oneOffIncome.date, isoDay(after + 1)), lte(oneOffIncome.date, isoDay(until)))).orderBy(asc(oneOffIncome.id));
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
   * What saving pots couldn't pay through `today`, so "Over" did (cents, see `overspendings`): per spending and per open
   * debt id, only those with such a part.
   */
  async function paidByLeftover(today: Day): Promise<{ spendings: Map<number, number>; debts: Map<number, number> }> {
    const cycle = mainIncome((await planInput()).incomes)?.cycle;
    const contributing = new Set((await activePots()).map((row) => row.id));
    const pots = (await db.select().from(pot).where(eq(pot.kind, "saving")).orderBy(asc(pot.id))).map((row) => potInput(row, contributing.has(row.id)));
    const spent = (await db.select().from(spending).where(isNotNull(spending.potId)).orderBy(asc(spending.id)))
      .sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""))
      .map((row) => ({ source: "spendings" as const, id: row.id, potId: row.potId, day: parseDay(row.date), amount: row.amount }));
    const owed = (await db.select().from(debt).where(and(isNull(debt.spendingId), isNotNull(debt.potId))).orderBy(asc(debt.id)))
      .map((row) => ({ source: "debts" as const, id: row.id, potId: row.potId, day: parseDay(row.date), amount: row.amount }));
    const topUps = (await db.select().from(potTopUp).orderBy(asc(potTopUp.id))).map((row) => ({ potId: row.potId, day: parseDay(row.date), amount: row.amount }));
    const result = { spendings: new Map<number, number>(), debts: new Map<number, number>() };
    for (const { spending: row, amount } of overspendings(pots, [...spent, ...owed], cycle, today, topUps)) result[row.source].set(row.id, amount);
    log.debug("saving pots overspent", { spendings: [...result.spendings.keys()], debts: [...result.debts.keys()] });
    return result;
  }

  /**
   * Saving-pot spendings (not paid with cash: those never left the current account) minus buffer withdrawals up to a
   * checkpoint: what its balance misses because saving-pot purchases haven't come back from the buffer account yet.
   * Running-pot spendings are paid from the current account for good. Same day: with a time after the checkpoint's,
   * it's after it. `byLeftover`: the part of a spending (id) "Over" paid, which doesn't come back.
   */
  async function toWithdrawAt(checkpoint: { date: string; time: string | null }, byLeftover: ReadonlyMap<number, number>) {
    const upTo = (row: { date: string; time: string | null }) => inBalance(row, checkpoint);
    const spendings = (await db
          .select({ id: spending.id, potId: spending.potId, date: spending.date, time: spending.time, amount: spending.amount })
          .from(spending)
          .where(and(isNotNull(spending.potId), eq(spending.cash, false), lte(spending.date, checkpoint.date))).orderBy(asc(spending.id)))
      .filter(upTo)
      .map((row) => ({ ...row, amount: row.amount - (byLeftover.get(row.id) ?? 0) }));
    const withdrawals = (await db
          .select({ date: bufferWithdrawal.date, time: bufferWithdrawal.time, amount: bufferWithdrawal.amount })
          .from(bufferWithdrawal)
          .where(lte(bufferWithdrawal.date, checkpoint.date)).orderBy(asc(bufferWithdrawal.id)))
      .filter(upTo);
    return toWithdraw(
      spendings,
      withdrawals,
      savingPotStarts(await db.select({ id: pot.id, kind: pot.kind, from: pot.from }).from(pot)),
    );
  }

  /**
   * What the running pots still hold of the termijn of `today`, against a current-account checkpoint: only spendings
   * paid by the checkpoint (same rule as `toWithdrawAt`) have left the balance; cash ones too, their money left at the
   * ATM. `owed` debts count as spent: free to spend is already lower by them.
   */
  async function reservesAt(checkpoint: { date: string; time: string | null }, today: Day, owed: DebtRow[]): Promise<PotReserve[]> {
    const cycle = mainIncome((await planInput()).incomes)?.cycle;
    const dates = outingDates(await db.select({ id: outing.id, date: outing.date }).from(outing));
    const spendings = (await db
          .select({ potId: spending.potId, date: spending.date, time: spending.time, outingId: spending.outingId, amount: spending.amount })
          .from(spending)
          .where(and(isNotNull(spending.potId), lte(spending.date, checkpoint.date))).orderBy(asc(spending.id)))
      .filter((row) => inBalance(row, checkpoint))
      .concat(owed.map((row) => ({ ...row, time: null })))
      .map((row) => ({ potId: row.potId, day: parseDay(countingDate(row, dates)), paid: parseDay(row.date), amount: row.amount }));
    return runningReserves((await activePots()).map((row) => potInput(row)), spendings, cycle, today);
  }

  /**
   * What the buffer account misses for the saving pots (cents, never below 0): the pots plus what is still to be
   * withdrawn − its expected balance today − the buffer transfers still planned this termijn. `since` a
   * current-account checkpoint: as of that balance, so money moved after it still counts as missing.
   */
  async function bufferMissing(buffer: { pots: number; toWithdraw: number }, expected: number | null, today: Day, since?: { day: Day; time: string | null }) {
    if (expected === null) return 0;
    const input = await planInput();
    const planned = movementsBetween(input, since?.day ?? today, periodAt(mainIncome(input.incomes)?.cycle, today).end)
      .filter((movement) => movement.kind === "buffer")
      .reduce((total, movement) => total + movement.amount, 0);
    let moved = 0;
    if (since) {
      const { checkpoints, since: latest } = await reconcileAccount("buffer", null, today, today, today);
      moved = [...checkpoints.flatMap((checkpoint) => checkpoint.changes), ...latest]
        .filter((change) => change.kind === "fromCurrent" || change.kind === "potTopUp")
        .filter((change) => changePosition(change) > checkpointPosition(since))
        .reduce((total, change) => total + change.amount, 0);
    }
    return Math.max(0, buffer.pots + buffer.toWithdraw - expected + moved - planned);
  }

  const linesByKey = async (keys: string[]) => await db.select().from(bookedLine).where(inArray(bookedLine.key, keys)).orderBy(asc(bookedLine.date), asc(binary(bookedLine.key)));

  /**
   * Transfers linked to an income that moved less than that income's latest payment, from the booked bank lines up to
   * `day` only (cents). Judged once the lines run past the transfer's day.
   */
  async function incomeTransferShortages(day: Day): Promise<IncomeTransferShortage[]> {
    const upTo = lte(bookedLine.date, isoDay(day));
    const last = (await first(db.select({ date: sql<string | null>`max(${bookedLine.date})` }).from(bookedLine).where(upTo)))?.date;
    if (!last) return [];
    const shortages = await inOrder((await planInput()).transfers, async (transfer): Promise<IncomeTransferShortage[]> => {
      if (typeof transfer.amount !== "object" || !("income" in transfer.amount)) return [];
      const payment = await first(db
              .select({ date: bookedLine.planDate, amount: sql<number>`sum(${bookedLine.amount})`.mapWith(Number) })
              .from(bookedLine)
              .where(and(eq(bookedLine.planKind, "income"), eq(bookedLine.planIncomeId, transfer.amount.income), upTo))
              .groupBy(bookedLine.planDate)
              .orderBy(desc(bookedLine.planDate))
              .limit(1));
      if (!payment?.date) return [];
      const planned = nextOccurrence(transfer.cycle, parseDay(payment.date) - 1);
      if (parseDay(last) <= planned) return [];
      const { amount: moved } = await one(db
              .select({ amount: sql<number>`coalesce(-sum(${bookedLine.amount}), 0)`.mapWith(Number) })
              .from(bookedLine)
              .where(
                and(eq(bookedLine.planKind, "transfer"), eq(bookedLine.planTransfer, transfer.name), eq(bookedLine.planDate, isoDay(planned)), upTo),
              ));
      if (moved >= payment.amount) return [];
      return [{ name: transfer.name, account: transfer.account ?? "fixed", day: planned, received: payment.amount, moved, missing: payment.amount - moved }];
    });
    return shortages.flat();
  }

  /** Lazily, once: the real scenario's plan, for validating plan links. */
  function lazyPlanInput(): () => Promise<PlanInput> {
    let cached: PlanInput | undefined;
    return async () => (cached ??= await planInput());
  }

  /**
   * New bounds of an expense may not leave out an occurrence that booked lines are linked to: their lines would
   * lose their meaning, as with deleting it.
   */
  async function assertBoundsKeepLinks(
    target: Db | Tx,
    id: number,
    bounds: { from: string | null; until: string | null },
    path = "",
  ) {
    const days = boundsOf(bounds);
    const outside = (await target
          .select({ kind: bookedLine.planKind, date: bookedLine.planDate })
          .from(bookedLine)
          .where(
            and(
              eq(bookedLine.planExpenseId, id),
              inArray(bookedLine.planKind, ["expense", "refund"]),
            ),
          ).orderBy(asc(bookedLine.date), asc(binary(bookedLine.key))))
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
  async function linkedLine(
    target: Db | Tx,
    column: typeof bookedLine.planIncomeId | typeof bookedLine.planExpenseId | typeof bookedLine.planTransfer,
    values: (number | string)[],
  ) {
    if (!values.length) return undefined;
    return await first(target.select({ value: column, key: bookedLine.key }).from(bookedLine).where(inArray(column, values)));
  }

  /**
   * `removeIncomes`, `removeExpenses` and `removePots` are the only way these items are deleted: on their own, with
   * their scenario or by `replaceConfig`. They return how many there were. Incomes: 409 while booked lines are linked
   * to one or a transfer of `value` takes its amount from one.
   */
  async function removeIncomes(tx: Tx, ids: number[], value?: Settings): Promise<number> {
    if (!ids.length) return 0;
    const taken = linkedIncomeIds(value ?? (await getSettings())).find((id) => ids.includes(id));
    if (taken !== undefined) throw new HttpError(409, `Income ${taken} is linked to a transfer; change that transfer first`);
    const line = await linkedLine(tx, bookedLine.planIncomeId, ids);
    if (line) {
      throw new HttpError(409, `Income ${line.value} has booked lines linked to it; deactivate it instead or rebook ${line.key}`);
    }
    return (await tx.delete(income).where(inArray(income.id, ids)).returning({ id: income.id })).length;
  }

  /** 409 while booked lines are linked to one. */
  async function removeExpenses(tx: Tx, ids: number[]): Promise<number> {
    if (!ids.length) return 0;
    const line = await linkedLine(tx, bookedLine.planExpenseId, ids);
    if (line) {
      throw new HttpError(409, `Expense ${line.value} has booked lines linked to it; deactivate it instead or rebook ${line.key}`);
    }
    return (await tx.delete(expense).where(inArray(expense.id, ids)).returning({ id: expense.id })).length;
  }

  /** Their spendings stay, without pot. 409 when one has top-ups: those are real money on the buffer account. */
  async function removePots(tx: Tx, ids: number[], path = ""): Promise<number> {
    if (!ids.length) return 0;
    const topUp = await first(tx.select({ potId: potTopUp.potId }).from(potTopUp).where(inArray(potTopUp.potId, ids)));
    if (topUp) throw new HttpError(409, `${path}pot ${topUp.potId} has top-ups; delete them first`);
    await tx.update(spending).set({ potId: null }).where(inArray(spending.potId, ids));
    await tx.update(debt).set({ potId: null }).where(inArray(debt.potId, ids));
    return (await tx.delete(pot).where(inArray(pot.id, ids)).returning({ id: pot.id })).length;
  }

  /** Booked lines link a transfer by name: one that `next` drops can't have any. */
  async function assertDroppedTransfers(target: Db | Tx, next: Settings) {
    const line = await linkedLine(target, bookedLine.planTransfer, await droppedTransfers(next));
    if (line) {
      throw new HttpError(
        409,
        `Transfer "${line.value}" has booked lines linked to it by name; keep the name or rebook ${line.key}`,
      );
    }
  }

  /** Transfers in the settings now that `next` no longer has. */
  const droppedTransfers = async (next: Settings) =>
    (await getSettings())
      .transfers.map((transfer) => transfer.name)
      .filter(
        (name) => !next.transfers.some((transfer) => transfer.name === name),
      );

  return {
    async listCategories(): Promise<CategoryDto[]> {
      return (await db
              .select()
              .from(category)
              .orderBy(byName(category.name)))
        .map(categoryDto);
    },
    async createCategory(input: CategoryCreate): Promise<CategoryDto> {
      try {
        const row = await one(db
                  .insert(category)
                  .values({ name: input.name, excluded: input.excluded ?? false })
                  .returning());
        return categoryDto(row);
      } catch (error) {
        conflict(error, `Category "${input.name}" already exists`);
      }
    },
    async updateCategory(id: number, patch: CategoryPatch): Promise<CategoryDto> {
      if (patch.name === undefined && patch.excluded === undefined) {
        const row = await first(db.select().from(category).where(eq(category.id, id)));
        return row ? categoryDto(row) : notFound("Category", id);
      }
      try {
        const row = await first(db
                  .update(category)
                  .set(patch)
                  .where(eq(category.id, id))
                  .returning());
        return row ? categoryDto(row) : notFound("Category", id);
      } catch (error) {
        conflict(error, `Category "${patch.name}" already exists`);
      }
    },
    /** Spendings and counterparties keep existing, without category. */
    async deleteCategory(id: number): Promise<void> {
      await db.transaction(async (tx) => {
        await tx.update(spending).set({ categoryId: null }).where(eq(spending.categoryId, id));
        await tx.update(debt).set({ categoryId: null }).where(eq(debt.categoryId, id));
        await tx.update(counterparty).set({ categoryId: null }).where(eq(counterparty.categoryId, id));
        const row = await first(tx.delete(category).where(eq(category.id, id)).returning());
        if (!row) notFound("Category", id);
      });
    },

    async listOutings(): Promise<OutingDto[]> {
      return (await db
              .select()
              .from(outing)
              .orderBy(sql`${outing.date} is null`, desc(outing.date), desc(outing.id)))
        .map(outingDto);
    },
    getOuting,
    async createOuting(input: OutingCreate): Promise<OutingDto> {
      const row = await one(db
              .insert(outing)
              .values({ name: input.name, ...outingRange(input.date ?? null, input.endDate ?? null), note: input.note ?? null })
              .returning());
      return outingDto(row);
    },
    /** `date` and `endDate` are checked merged with the stored row. */
    async updateOuting(id: number, patch: OutingPatch): Promise<OutingDto> {
      const values = { ...patch };
      if (patch.date !== undefined || patch.endDate !== undefined) {
        const current = await getOuting(id);
        Object.assign(
          values,
          outingRange(
            patch.date === undefined ? current.date : patch.date,
            patch.endDate === undefined ? current.endDate : patch.endDate,
          ),
        );
      }
      const row = await first(db.update(outing).set(values).where(eq(outing.id, id)).returning());
      return row ? outingDto(row) : notFound("Outing", id);
    },
    /** Its spendings stay, without outing. */
    async deleteOuting(id: number): Promise<void> {
      await db.transaction(async (tx) => {
        await tx.update(spending).set({ outingId: null }).where(eq(spending.outingId, id));
        await tx.update(debt).set({ outingId: null }).where(eq(debt.outingId, id));
        const row = await first(tx.delete(outing).where(eq(outing.id, id)).returning());
        if (!row) notFound("Outing", id);
      });
    },

    async listCounterparties(): Promise<CounterpartyDto[]> {
      const aliases = await db.select().from(counterpartyAlias).orderBy(asc(counterpartyAlias.id));
      return (await db
              .select()
              .from(counterparty)
              .orderBy(byName(counterparty.name)))
        .map((row) => counterpartyDto(row, aliases));
    },
    getCounterparty,
    async createCounterparty(input: CounterpartyCreate): Promise<CounterpartyDto> {
      await assertRefs(input);
      const id = await db.transaction(async (tx) => {
        const row = await one(tx
                  .insert(counterparty)
                  .values({
                    name: input.name,
                    categoryId: input.categoryId ?? null,
                    handling: input.handling ?? "ask",
                    note: input.note ?? null,
                  })
                  .returning());
        await setAliases(tx, row.id, "iban", input.ibans ?? []);
        await setAliases(tx, row.id, "name", input.names ?? []);
        return row.id;
      });
      return await getCounterparty(id);
    },
    async updateCounterparty(id: number, patch: CounterpartyPatch): Promise<CounterpartyDto> {
      await assertRefs(patch);
      const { ibans, names, ...fields } = patch;
      await db.transaction(async (tx) => {
        const row = Object.keys(fields).length
          ? await first(tx.update(counterparty).set(fields).where(eq(counterparty.id, id)).returning())
          : await first(tx.select().from(counterparty).where(eq(counterparty.id, id)));
        if (!row) notFound("Counterparty", id);
        await setAliases(tx, id, "iban", ibans);
        await setAliases(tx, id, "name", names);
      });
      return await getCounterparty(id);
    },
    /** Its spendings and one-off incomes stay, without counterparty. */
    async deleteCounterparty(id: number): Promise<void> {
      await db.transaction(async (tx) => {
        await tx.update(spending).set({ counterpartyId: null }).where(eq(spending.counterpartyId, id));
        await tx.update(oneOffIncome).set({ counterpartyId: null }).where(eq(oneOffIncome.counterpartyId, id));
        await tx.delete(counterpartyAlias).where(eq(counterpartyAlias.counterpartyId, id));
        const row = await first(tx.delete(counterparty).where(eq(counterparty.id, id)).returning());
        if (!row) notFound("Counterparty", id);
      });
    },

    /** Newest first; within a day by time, unknown time last. */
    async listSpendings(filter: SpendingFilter = {}): Promise<SpendingDto[]> {
      const rows = await db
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
              .orderBy(desc(spending.date), sql`${spending.time} is null`, desc(spending.time), desc(spending.id));
      return (filter.withoutPot ? withoutPot(rows, (await getSettings()).potsFrom ?? null) : rows).map(spendingDto);
    },
    getSpending,
    /** Without a categoryId the counterparty's default category is used. */
    async createSpending(input: SpendingCreate, today: Day): Promise<SpendingDto> {
      return await db.transaction(async (tx) => await insertSpending(tx, input, today));
    },
    async updateSpending(id: number, patch: SpendingPatch): Promise<SpendingDto> {
      await assertRefs(patch);
      const row = await first(db.update(spending).set(spendingValues(patch)).where(eq(spending.id, id)).returning());
      return row ? spendingDto(row) : notFound("Spending", id);
    },
    /** Its statement lines count as not booked again, the debts it settled as open. */
    async deleteSpending(id: number): Promise<void> {
      await db.transaction(async (tx) => {
        await reopenDebts(tx, [id]);
        const freed = (await tx.delete(bookedLine).where(eq(bookedLine.spendingId, id)).returning()).length;
        const row = await first(tx.delete(spending).where(eq(spending.id, id)).returning());
        if (!row) notFound("Spending", id);
        log.info("spending deleted", { id, freedLines: freed });
      });
    },

    /** Open ones first, then newest first. */
    async listDebts(filter: DebtFilter = {}): Promise<DebtDto[]> {
      return (await db
              .select()
              .from(debt)
              .where(
                and(
                  filter.open === undefined ? undefined : filter.open ? isNull(debt.spendingId) : isNotNull(debt.spendingId),
                  filter.potId ? eq(debt.potId, filter.potId) : undefined,
                  filter.spendingId ? eq(debt.spendingId, filter.spendingId) : undefined,
                ),
              )
              .orderBy(sql`${debt.spendingId} is not null`, desc(debt.date), desc(debt.id)))
        .map(debtDto);
    },
    getDebt,
    async createDebt(input: DebtCreate, today: Day): Promise<DebtDto> {
      await assertRefs(input);
      const date = input.date ?? isoDay(today);
      assertDebtDate(date, today);
      const row = await one(db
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
              .returning());
      log.info("debt created", { id: row.id });
      return debtDto(row);
    },
    /** `spendingId` settles it with an existing spending, null opens it again. */
    async updateDebt(id: number, patch: DebtPatch, today: Day): Promise<DebtDto> {
      const current = await getDebt(id);
      await assertRefs(patch);
      if (patch.date !== undefined) assertDebtDate(patch.date, today);
      if (patch.spendingId != null && !(await first(db.select({ id: spending.id }).from(spending).where(eq(spending.id, patch.spendingId))))) {
        throw new HttpError(400, `spendingId: spending ${patch.spendingId} does not exist`);
      }
      if (Object.keys(patch).length === 0) return current;
      const row = await one(db
              .update(debt)
              .set({ ...patch, amount: patch.amount === undefined ? undefined : toCents(patch.amount) })
              .where(eq(debt.id, id))
              .returning());
      if (patch.spendingId !== undefined) log.info("debt settlement changed", { id, spendingId: patch.spendingId });
      return debtDto(row);
    },
    /** The spending that settled it stays. */
    async deleteDebt(id: number): Promise<void> {
      const row = await first(db.delete(debt).where(eq(debt.id, id)).returning({ id: debt.id }));
      if (!row) notFound("Debt", id);
      log.info("debt deleted", { id });
    },

    /** Newest first; within a day by time, unknown time last. */
    async listOneOffIncomes(filter: OneOffIncomeFilter = {}): Promise<OneOffIncomeDto[]> {
      return (await db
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
              ))
        .map(oneOffIncomeDto);
    },
    getOneOffIncome,
    async createOneOffIncome(input: OneOffIncomeCreate, today: Day): Promise<OneOffIncomeDto> {
      return await insertOneOffIncome(db, input, today);
    },
    async updateOneOffIncome(id: number, patch: OneOffIncomePatch): Promise<OneOffIncomeDto> {
      await assertRefs(patch);
      const row = await first(db
              .update(oneOffIncome)
              .set(oneOffIncomeValues(patch))
              .where(eq(oneOffIncome.id, id))
              .returning());
      return row ? oneOffIncomeDto(row) : notFound("One-off income", id);
    },
    /** Its statement lines count as not booked again. */
    async deleteOneOffIncome(id: number): Promise<void> {
      await db.transaction(async (tx) => {
        const freed = (await tx.delete(bookedLine).where(eq(bookedLine.oneOffIncomeId, id)).returning()).length;
        const row = await first(tx.delete(oneOffIncome).where(eq(oneOffIncome.id, id)).returning());
        if (!row) notFound("One-off income", id);
        log.info("one-off income deleted", { id, freedLines: freed });
      });
    },

    async listBookedLines(filter: BookedLineFilter = {}): Promise<BookedLineDto[]> {
      return (await db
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
              .orderBy(asc(bookedLine.date), asc(binary(bookedLine.key))))
        .map(bookedLineDto);
    },
    /**
     * All or nothing: an already booked line is a 409 and nothing is saved. Returns the created spending,
     * one-off income or savings transfer per booking (null for a plan item).
     */
    async book(items: Booking[], today: Day): Promise<Booked[]> {
      const keys = items.flatMap((item) => item.lines.map((line) => line.key));
      const booked = await db
              .select({ key: bookedLine.key })
              .from(bookedLine)
              .where(inArray(bookedLine.key, keys)).orderBy(asc(bookedLine.date), asc(binary(bookedLine.key)));
      if (booked.length > 0) {
        throw new HttpError(409, `Al geboekt: ${booked.map((row) => row.key).join("; ")}`);
      }
      const input = lazyPlanInput();
      const prepared = await inOrder(items, async (item, index) => await prepareBooking(item, `[${index}]`, input));
      const result = await db.transaction(async (tx) => await inOrder(prepared, async (item) => await insertBooking(tx, item, today)));
      log.info("lines booked", { lines: keys.length, to: bookedTargets(await linesByKey(keys)) });
      return result;
    },
    /**
     * Book lines anew, atomically: their current booking goes (its spending, one-off income, savings transfer, buffer
     * withdrawal, cash movement or pot top-up is deleted; 400 when another line not in `keys` belongs to it too) and `booking` is made from the lines'
     * saved key, date and amount, in the order of `keys`. Debts the old spending settled are open again unless `booking`
     * settles them (`debtIds`).
     */
    async rebook(input: Rebook, today: Day): Promise<Booked> {
      const before = bookedTargets(await linesByKey(input.keys));
      const result = await db.transaction(async (tx) => {
        const rows = await tx
                  .select()
                  .from(bookedLine)
                  .where(inArray(bookedLine.key, input.keys)).orderBy(asc(bookedLine.date), asc(binary(bookedLine.key)));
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
          const other = await first(tx
                      .select({ key: bookedLine.key, id: column })
                      .from(bookedLine)
                      .where(
                        and(inArray(column, ids), notInArray(bookedLine.key, input.keys)),
                      ));
          if (other) {
            throw new HttpError(
              400,
              `keys: line ${other.key} also belongs to ${label} ${other.id}; add its key too`,
            );
          }
          if (field === "spendingId") await reopenDebts(tx, ids);
          await tx.delete(bookedLine).where(inArray(column, ids));
          await tx.delete(table).where(inArray(table.id, ids));
        }
        await tx.delete(bookedLine).where(inArray(bookedLine.key, input.keys));
        const lines = input.keys.map((key) => {
          const row = byKey.get(key)!;
          return { key, date: row.date, amount: toEuros(row.amount) };
        });
        const item = await prepareBooking(
          { ...input.booking, lines },
          "booking",
          lazyPlanInput(),
        );
        return await insertBooking(tx, item, today);
      });
      log.info("lines rebooked", { lines: input.keys.length, from: before, to: bookedTargets(await linesByKey(input.keys)) });
      return result;
    },
    /** Skipped lines (old bookings): they count nowhere. */
    async countSkippedLines(): Promise<number> {
      return (await first(db
              .select({ count: sql<number>`count(*)`.mapWith(Number) })
              .from(bookedLine)
              .where(isNotNull(bookedLine.skipReason))))!.count;
    },
    /** Unbook a skipped or plan-linked line; lines of a spending, one-off income or savings transfer go with it. */
    async deleteBookedLine(key: string): Promise<void> {
      const row = await first(db.select().from(bookedLine).where(eq(bookedLine.key, key)));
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
      await db.delete(bookedLine).where(eq(bookedLine.key, key));
      log.info("line unbooked", { date: row.date, from: bookedTargets([row]) });
    },

    async listIncomes(): Promise<IncomeDto[]> {
      return (await db.select().from(income).orderBy(asc(binary(income.name)))).map(incomeDto);
    },
    getIncome,
    async createIncome(input: IncomeCreate): Promise<IncomeDto> {
      await assertScenarios(input.scenarioIds);
      return await db.transaction(async (tx) => {
        const row = await one(tx
                  .insert(income)
                  .values({
                    ...incomeValues(input),
                    name: input.name,
                    amounts: createdAmounts(input.amounts, input.amount),
                    cycle: input.cycle,
                  })
                  .returning());
        if (row.main) await tx.update(income).set({ main: false }).where(ne(income.id, row.id));
        return incomeDto(row);
      });
    },
    async updateIncome(id: number, patch: IncomePatch, today: Day): Promise<IncomeDto> {
      await assertScenarios(patch.scenarioIds);
      return await db.transaction(async (tx) => {
        const amounts = await patchedAmounts(
          patch,
          patch.amount,
          async () => (await first(tx.select({ amounts: income.amounts }).from(income).where(eq(income.id, id))))?.amounts ?? notFound("Income", id),
          today,
        );
        logAmountChange("income", id, patch);
        const row = await first(tx.update(income).set(incomeValues(patch, amounts)).where(eq(income.id, id)).returning());
        if (!row) notFound("Income", id);
        if (patch.main) await tx.update(income).set({ main: false }).where(ne(income.id, id));
        return incomeDto(row);
      });
    },
    async deleteIncome(id: number): Promise<void> {
      await db.transaction(async (tx) => {
        if (!await removeIncomes(tx, [id])) notFound("Income", id);
      });
      log.info("income deleted", { id });
    },

    async listExpenses(): Promise<ExpenseDto[]> {
      return (await db.select().from(expense).orderBy(asc(binary(expense.name)))).map(expenseDto);
    },
    getExpense,
    async createExpense(input: ExpenseCreate): Promise<ExpenseDto> {
      await assertScenarios(input.scenarioIds);
      const row = await one(db
              .insert(expense)
              .values({
                ...expenseValues(input),
                name: input.name,
                amounts: createdAmounts(input.amounts, input.amount),
                cycle: input.cycle,
                account: input.account,
              })
              .returning());
      return expenseDto(row);
    },
    async updateExpense(id: number, patch: ExpensePatch, today: Day): Promise<ExpenseDto> {
      await assertScenarios(patch.scenarioIds);
      if (patch.from !== undefined || patch.until !== undefined) {
        const current = await getExpense(id);
        const bounds = { from: patch.from ?? null, until: patch.until ?? null };
        if (patch.from === undefined) bounds.from = current.from;
        if (patch.until === undefined) bounds.until = current.until;
        if (bounds.from !== null && bounds.until !== null && bounds.from > bounds.until) {
          throw new HttpError(400, `until: ${bounds.until} is before from ${bounds.from}`);
        }
        await assertBoundsKeepLinks(db, id, bounds);
      }
      const amounts = await patchedAmounts(
        patch,
        patch.amount,
        async () => (await first(db.select({ amounts: expense.amounts }).from(expense).where(eq(expense.id, id))))?.amounts ?? notFound("Expense", id),
        today,
      );
      logAmountChange("expense", id, patch);
      const row = await first(db.update(expense).set(expenseValues(patch, amounts)).where(eq(expense.id, id)).returning());
      return row ? expenseDto(row) : notFound("Expense", id);
    },
    async deleteExpense(id: number): Promise<void> {
      await db.transaction(async (tx) => {
        if (!await removeExpenses(tx, [id])) notFound("Expense", id);
      });
      log.info("expense deleted", { id });
    },

    listScenarios,
    realScenarioId,
    async createScenario(input: ScenarioCreate): Promise<ScenarioDto> {
      try {
        const created = await db.transaction(async (tx) => {
          if (input.real) await tx.update(scenario).set({ real: false });
          return await one(tx
                      .insert(scenario)
                      .values({ name: input.name, real: input.real ?? false, startDate: input.startDate ?? null })
                      .returning(scenarioColumns));
        });
        log.info("scenario created", { id: created.id, real: created.real, hasStartDate: created.startDate !== null });
        return created;
      } catch (error) {
        conflict(error, `Scenario "${input.name}" already exists`);
      }
    },
    async updateScenario(id: number, patch: ScenarioPatch): Promise<ScenarioDto> {
      const current = (await listScenarios()).find((row) => row.id === id) ?? notFound("Scenario", id);
      if (patch.real === false && current.real) {
        throw new HttpError(400, "real: make another scenario real instead");
      }
      try {
        return await db.transaction(async (tx) => {
          if (patch.real && !current.real) await tx.update(scenario).set({ real: false });
          const row = await first(tx
                      .update(scenario)
                      .set(patch)
                      .where(eq(scenario.id, id))
                      .returning(scenarioColumns));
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
    async deleteScenario(id: number): Promise<void> {
      const current = (await listScenarios()).find((row) => row.id === id) ?? notFound("Scenario", id);
      if (current.real) throw new HttpError(409, "The real scenario can't be deleted; make another one real first");
      const removed = await db.transaction(async (tx) => {
        /** Takes the scenario off every item that has others too; returns the ids of those that don't. */
        const onlyHere = async (table: typeof income | typeof expense | typeof pot | typeof savingsAccount): Promise<number[]> => {
          const rows = await tx.select({ id: table.id, scenarioIds: table.scenarioIds }).from(table).orderBy(asc(table.id));
          const only: number[] = [];
          for (const row of rows) {
            if (!row.scenarioIds?.includes(id)) continue;
            const rest = row.scenarioIds.filter((value) => value !== id);
            if (rest.length === 0) only.push(row.id);
            else await tx.update(table).set({ scenarioIds: rest }).where(eq(table.id, row.id));
          }
          return only;
        };
        const [account] = await onlyHere(savingsAccount);
        if (account !== undefined) {
          throw new HttpError(409, `Savings account ${account} is only in this scenario; add it to another one first`);
        }
        const only = { incomes: await onlyHere(income), expenses: await onlyHere(expense), pots: await onlyHere(pot) };
        try {
          await removeIncomes(tx, only.incomes);
          await removeExpenses(tx, only.expenses);
          await removePots(tx, only.pots);
        } catch (error) {
          if (!(error instanceof HttpError)) throw error;
          throw new HttpError(error.status, `Only in this scenario, add it to another one first: ${error.message}`);
        }
        await tx.delete(scenario).where(eq(scenario.id, id));
        return only;
      });
      log.info("scenario deleted", { id, ...removed });
    },

    async listPots(): Promise<PotDto[]> {
      return (await db.select().from(pot).orderBy(byName(pot.name), asc(pot.id))).map(potDto);
    },
    getPot,
    async createPot(input: PotCreate, today: Day): Promise<PotDto> {
      await assertScenarios(input.scenarioIds);
      const row = await one(db
              .insert(pot)
              .values({
                ...potValues(input),
                name: input.name,
                kind: input.kind ?? "saving",
                amounts: createdAmounts(input.amounts, input.amountPerTerm),
                from: input.from ?? isoDay(today),
              })
              .returning());
      log.info("pot created", { id: row.id, kind: row.kind });
      return potDto(row);
    },
    /** 409 when `kind` changes while spendings or top-ups are linked. */
    async updatePot(id: number, patch: PotPatch, today: Day): Promise<PotDto> {
      await assertScenarios(patch.scenarioIds);
      if (patch.from !== undefined || patch.until !== undefined || patch.kind !== undefined) {
        const current = await getPot(id);
        const from = patch.from ?? current.from;
        const until = patch.until === undefined ? current.until : patch.until;
        if (until !== null && from > until) throw new HttpError(400, `until: ${until} is before from ${from}`);
        await assertKindChange(db, id, current.kind, patch.kind);
      }
      const amounts = await patchedAmounts(
        patch,
        patch.amountPerTerm,
        async () => (await first(db.select({ amounts: pot.amounts }).from(pot).where(eq(pot.id, id))))?.amounts ?? notFound("Pot", id),
        today,
      );
      logAmountChange("pot", id, patch);
      const row = await first(db.update(pot).set(potValues(patch, amounts)).where(eq(pot.id, id)).returning());
      return row ? potDto(row) : notFound("Pot", id);
    },
    /** Its spendings stay, without pot: they count as normal spendings again. 409 with top-ups. */
    async deletePot(id: number): Promise<void> {
      await db.transaction(async (tx) => {
        if (!await removePots(tx, [id])) notFound("Pot", id);
      });
      log.info("pot deleted", { id });
    },
    /**
     * Every pot with what it has had and spent through `today`, and the buffer account: the saving pots together,
     * what is still to be withdrawn, its expected balance and the contribution per termijn of the real scenario's
     * active saving pots. Pot spendings count in the termijn of their `potDate`; `selected` is the
     * termijn containing `day` (default today). Open debts count as spent, but not for the buffer account: their money
     * is still there.
     */
    async potsSummary(today: Day, day: Day = today): Promise<PotsSummaryDto> {
      const cycle = mainIncome((await planInput()).incomes)?.cycle;
      const termStart = periodAt(cycle, today).start;
      const selectedTerm = periodAt(cycle, day);
      const active = await activePots();
      const contributing = new Set(active.map((row) => row.id));
      const dates = outingDates(await db.select({ id: outing.id, date: outing.date }).from(outing));
      const spendings = (await db
              .select({
                id: spending.id,
                potId: spending.potId,
                date: spending.date,
                outingId: spending.outingId,
                amount: spending.amount,
                cash: spending.cash,
              })
              .from(spending)
              .where(isNotNull(spending.potId)).orderBy(asc(spending.id)))
        .map((row) => ({
          id: row.id,
          potId: row.potId,
          date: row.date,
          day: parseDay(countingDate(row, dates)),
          paid: parseDay(row.date),
          amount: row.amount,
          cash: row.cash,
        }));
      const owed = (await db
              .select()
              .from(debt)
              .where(and(isNull(debt.spendingId), isNotNull(debt.potId)))
              .orderBy(asc(debt.id)))
        .map((row) => ({ id: row.id, potId: row.potId, date: row.date, day: parseDay(countingDate(row, dates)), paid: parseDay(row.date), amount: row.amount }));
      const spent = [...spendings, ...owed];
      const topUps = (await db
              .select({ potId: potTopUp.potId, date: potTopUp.date, amount: potTopUp.amount })
              .from(potTopUp).orderBy(asc(potTopUp.id)))
        .map((row) => ({ potId: row.potId, day: parseDay(row.date), amount: row.amount }));
      const term = (t: PotTerm) => ({
        start: isoDay(t.start),
        end: isoDay(t.end),
        contributed: toEuros(t.contributed),
        toppedUp: toEuros(t.toppedUp),
        spent: toEuros(t.spent),
        difference: toEuros(t.difference),
        fromLeftover: toEuros(t.fromLeftover),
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
      const rows = await db.select().from(pot).orderBy(byName(pot.name), asc(pot.id));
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
          fromLeftover: toEuros(summary.fromLeftover),
          balance: toEuros(summary.balance),
          current: term(summary.current),
          selected: term(potTerm(input, spent, cycle, today, selectedTerm, topUps)),
          perTerm: summary.perTerm.map(term),
          averageSpentPerTerm:
            summary.averageSpentPerTerm === null ? null : Math.round(summary.averageSpentPerTerm) / 100,
        };
      });
      const withdrawals = await db
              .select({ amount: bufferWithdrawal.amount })
              .from(bufferWithdrawal)
              .where(lte(bufferWithdrawal.date, isoDay(today))).orderBy(asc(bufferWithdrawal.id));
      const latest = await latestCheckpoint("buffer");
      const expected = latest ? (await reconcileAccount("buffer", null, today, today, today)).expected : null;
      const byLeftover = await paidByLeftover(today);
      const savingStarts = savingPotStarts(rows);
      // An open debt came off its pot, but the pot's part of it is still on the buffer account.
      const stillThere = owed
        .filter((row) => row.paid <= today && toWithdraw([{ ...row, amount: 1 }], [], savingStarts) !== 0)
        .reduce((total, row) => total + row.amount - (byLeftover.debts.get(row.id) ?? 0), 0);
      const saved = pots
        .filter((row) => row.kind === "saving")
        .reduce((total, row) => total + toCents(row.balance), stillThere);
      // Cash pot spendings come off the pot but never left the current account: nothing to withdraw for them.
      const withdraw = toWithdraw(
        spendings
          .filter((row) => row.paid <= today && !row.cash)
          .map((row) => ({ ...row, amount: row.amount - (byLeftover.spendings.get(row.id) ?? 0) })),
        withdrawals,
        savingStarts,
      );
      return {
        pots,
        buffer: {
          pots: toEuros(saved),
          toWithdraw: toEuros(withdraw),
          toTransfer: toEuros(await bufferMissing({ pots: saved, toWithdraw: withdraw }, expected, today)),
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
    async trends(today: Day, filter: TrendsFilter = {}): Promise<TrendsDto> {
      const cycle = mainIncome((await planInput()).incomes)?.cycle;
      const term = periodAt(cycle, filter.date === undefined ? today : parseDay(filter.date));
      const dates = outingDates(await db.select({ id: outing.id, date: outing.date }).from(outing));
      const rows = (await db
              .select({
                date: spending.date,
                outingId: spending.outingId,
                categoryId: spending.categoryId,
                potId: spending.potId,
                amount: spending.amount,
              })
              .from(spending)
              .where(lte(spending.date, isoDay(today))).orderBy(asc(spending.id)))
        .map((row) => ({ ...row, day: parseDay(countingDate(row, dates)) }));
      const pots = await db.select().from(pot).orderBy(byName(pot.name), asc(pot.id));
      const saving = savingPotStarts(pots);
      const firstDay = (items: TrendSpending[], from = Infinity) => Math.min(from, ...items.map((s) => s.day));
      const trendOf = (items: TrendSpending[], since: Day): TrendDto =>
        trendDto(trend(items, cycle, term, today, Number.isFinite(since) ? since : today, filter.terms, filter.weeks));
      const total = counted(rows, await db.select({ id: category.id, excluded: category.excluded }).from(category).orderBy(asc(category.id)));
      const daily = total.filter((row) => row.potId === null || !saving.has(row.potId));
      return {
        total: trendOf(total, firstDay(total)),
        daily: trendOf(daily, firstDay(daily)),
        pots: pots.map((row) => {
          const own = rows.filter((s) => s.potId === row.id).map((s) => ({ ...s, day: parseDay(potDate(row, s, dates)) }));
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
    async assignPot(input: PotAssign): Promise<PotAssignResult> {
      return await db.transaction(async (tx) => {
        await assertRefs({ potId: input.potId, categoryId: input.categoryId, outingId: input.outingId });
        const match = and(
          isNull(spending.potId),
          input.categoryId ? eq(spending.categoryId, input.categoryId) : undefined,
          input.outingId ? eq(spending.outingId, input.outingId) : undefined,
          input.from ? gte(spending.date, input.from) : undefined,
          input.to ? lte(spending.date, input.to) : undefined,
        );
        const rows = await tx
                  .select()
                  .from(spending)
                  .where(match)
                  .orderBy(desc(spending.date), sql`${spending.time} is null`, desc(spending.time), desc(spending.id));
        if (input.apply && rows.length > 0) {
          await tx.update(spending)
                        .set({ potId: input.potId })
                        .where(inArray(spending.id, rows.map((row) => row.id)));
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
    async listPotTopUps(filter: PotTopUpFilter = {}): Promise<PotTopUpDto[]> {
      return (await db
              .select()
              .from(potTopUp)
              .where(
                and(
                  filter.potId ? eq(potTopUp.potId, filter.potId) : undefined,
                  filter.from ? gte(potTopUp.date, filter.from) : undefined,
                  filter.to ? lte(potTopUp.date, filter.to) : undefined,
                ),
              )
              .orderBy(desc(potTopUp.date), sql`${potTopUp.time} is null`, desc(potTopUp.time), desc(potTopUp.id)))
        .map(potTopUpDto);
    },
    async getPotTopUp(id: number): Promise<PotTopUpDto> {
      const row = await first(db.select().from(potTopUp).where(eq(potTopUp.id, id)));
      return row ? potTopUpDto(row) : notFound("Pot top-up", id);
    },
    /** Only for a saving pot (400 otherwise); not in the future. */
    async createPotTopUp(input: PotTopUpCreate, today: Day): Promise<PotTopUpDto> {
      return await insertPotTopUp(db, input, today);
    },
    /** Same rules as creating: a saving pot, not in the future. */
    async updatePotTopUp(id: number, patch: PotTopUpPatch, today: Day): Promise<PotTopUpDto> {
      if (patch.potId !== undefined) await assertSavingPot(db, patch.potId);
      if (patch.date !== undefined && patch.date > isoDay(today)) {
        throw new HttpError(400, "date: a pot top-up can't be in the future");
      }
      const { amount, ...rest } = patch;
      const row = await first(db
              .update(potTopUp)
              .set({ ...rest, ...(amount === undefined ? {} : { amount: toCents(amount) }) })
              .where(eq(potTopUp.id, id))
              .returning());
      if (!row) notFound("Pot top-up", id);
      log.info("pot top-up updated", { id, potId: row.potId });
      return potTopUpDto(row);
    },
    /** Its statement lines count as not booked again. */
    async deletePotTopUp(id: number): Promise<void> {
      await db.transaction(async (tx) => {
        const freed = (await tx.delete(bookedLine).where(eq(bookedLine.potTopUpId, id)).returning()).length;
        const row = await first(tx.delete(potTopUp).where(eq(potTopUp.id, id)).returning());
        if (!row) notFound("Pot top-up", id);
        log.info("pot top-up deleted", { id, potId: row.potId, freedLines: freed });
      });
    },

    async listBufferWithdrawals(filter: BufferWithdrawalFilter = {}): Promise<BufferWithdrawalDto[]> {
      return (await db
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
              ))
        .map(bufferWithdrawalDto);
    },
    async createBufferWithdrawal(input: BufferWithdrawalCreate, today: Day): Promise<BufferWithdrawalDto> {
      return await insertBufferWithdrawal(db, input, today);
    },
    /** Its statement lines count as not booked again. */
    async deleteBufferWithdrawal(id: number): Promise<void> {
      await db.transaction(async (tx) => {
        const freed = (await tx.delete(bookedLine).where(eq(bookedLine.bufferWithdrawalId, id)).returning()).length;
        const row = await first(tx.delete(bufferWithdrawal).where(eq(bufferWithdrawal.id, id)).returning());
        if (!row) notFound("Buffer withdrawal", id);
        log.info("buffer withdrawal deleted", { id, freedLines: freed });
      });
    },

    /**
     * Cash overview: the balance at the end of `today`, and every movement and cash spending in chronological order
     * with the running balance (euros). `any` is false without a single movement or cash spending.
     */
    async cashSummary(today: Day): Promise<{ any: boolean; balance: number; entries: CashEntry[] }> {
      const movements = await db.select().from(cashMovement).orderBy(asc(cashMovement.id));
      const spendings = await db
              .select({ id: spending.id, date: spending.date, time: spending.time, amount: spending.amount, description: spending.description })
              .from(spending)
              .where(eq(spending.cash, true)).orderBy(asc(spending.id));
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
    async listCashMovements(filter: CashMovementFilter = {}): Promise<CashMovementDto[]> {
      return (await db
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
              ))
        .map(cashMovementDto);
    },
    async createCashMovement(input: CashMovementCreate, today: Day): Promise<CashMovementDto> {
      return await insertCashMovement(db, input, today);
    },
    /** Its statement lines count as not booked again. */
    async deleteCashMovement(id: number): Promise<void> {
      await db.transaction(async (tx) => {
        const freed = (await tx.delete(bookedLine).where(eq(bookedLine.cashMovementId, id)).returning()).length;
        const row = await first(tx.delete(cashMovement).where(eq(cashMovement.id, id)).returning());
        if (!row) notFound("Cash movement", id);
        log.info("cash movement deleted", { id, kind: row.kind, freedLines: freed });
      });
    },

    async listSavingsAccounts(): Promise<SavingsAccountDto[]> {
      const rows = await db.select().from(savingsAccount).orderBy(byName(savingsAccount.name));
      return await inOrder(rows, toSavingsAccountDto);
    },
    getSavingsAccount,
    /** With `balance`, its first checkpoint is saved too. */
    async createSavingsAccount(input: SavingsAccountCreate, today: Day): Promise<SavingsAccountDto> {
      await assertScenarios(input.scenarioIds);
      if (input.balance) assertNotFuture(input.balance.date, today);
      const id = await db.transaction(async (tx) => {
        let row: SavingsAccountRow;
        try {
          row = await one(tx
                    .insert(savingsAccount)
                    .values({
                      name: input.name,
                      iban: input.iban ?? null,
                      until: input.until ?? null,
                      withdrawals: input.withdrawals ?? [],
                      scenarioIds: input.scenarioIds ?? null,
                      note: input.note ?? null,
                    })
                    .returning());
        } catch (error) {
          conflict(error, "iban: another savings account has this IBAN");
        }
        if (input.balance) {
          await tx.insert(balance)
                        .values({
                          account: "savings",
                          savingsAccountId: row.id,
                          date: input.balance.date,
                          amount: toCents(input.balance.amount),
                        });
        }
        return row.id;
      });
      return await getSavingsAccount(id);
    },
    async updateSavingsAccount(id: number, patch: SavingsAccountPatch): Promise<SavingsAccountDto> {
      await assertScenarios(patch.scenarioIds);
      let row: SavingsAccountRow | undefined;
      try {
        row = Object.keys(patch).length
          ? await first(db.update(savingsAccount).set(patch).where(eq(savingsAccount.id, id)).returning())
          : await first(db.select().from(savingsAccount).where(eq(savingsAccount.id, id)));
      } catch (error) {
        conflict(error, "iban: another savings account has this IBAN");
      }
      if (!row) notFound("Savings account", id);
      return await getSavingsAccount(id);
    },
    /** Its checkpoints and transfers go with it; the transfers' statement lines are freed. */
    async deleteSavingsAccount(id: number): Promise<void> {
      await db.transaction(async (tx) => {
        await tx.update(settings).set({ leftoverAccountId: null }).where(eq(settings.leftoverAccountId, id));
        await tx.delete(balance).where(eq(balance.savingsAccountId, id));
        const transferIds = (await tx
                  .select({ id: savingsTransfer.id })
                  .from(savingsTransfer)
                  .where(eq(savingsTransfer.savingsAccountId, id)).orderBy(asc(savingsTransfer.id)))
          .map((r) => r.id);
        if (transferIds.length) await tx.delete(bookedLine).where(inArray(bookedLine.savingsTransferId, transferIds));
        await tx.delete(savingsTransfer).where(eq(savingsTransfer.savingsAccountId, id));
        const row = await first(tx.delete(savingsAccount).where(eq(savingsAccount.id, id)).returning());
        if (!row) notFound("Savings account", id);
      });
    },

    async listSavingsTransfers(filter: SavingsTransferFilter = {}): Promise<SavingsTransferDto[]> {
      return (await db
              .select()
              .from(savingsTransfer)
              .where(
                and(
                  filter.savingsAccountId ? eq(savingsTransfer.savingsAccountId, filter.savingsAccountId) : undefined,
                  filter.from ? gte(savingsTransfer.date, filter.from) : undefined,
                  filter.to ? lte(savingsTransfer.date, filter.to) : undefined,
                ),
              )
              .orderBy(...newestTransferFirst))
        .map(savingsTransferDto);
    },
    async createSavingsTransfer(input: SavingsTransferCreate, today: Day): Promise<SavingsTransferDto> {
      await resolveSavingsAccount(input.savingsAccountId, "savingsAccountId");
      return await insertSavingsTransfer(db, input, today);
    },
    /** Its statement lines count as not booked again. */
    async deleteSavingsTransfer(id: number): Promise<void> {
      await db.transaction(async (tx) => {
        const freed = (await tx.delete(bookedLine).where(eq(bookedLine.savingsTransferId, id)).returning()).length;
        const row = await first(tx.delete(savingsTransfer).where(eq(savingsTransfer.id, id)).returning());
        if (!row) notFound("Savings transfer", id);
        log.info("savings transfer deleted", { id, freedLines: freed });
      });
    },

    getSettings,

    async putSettings(value: Settings): Promise<Settings> {
      checkLinkedIncomes(
        value,
        new Set(
          (await db
                        .select({ id: income.id })
                        .from(income))
            .map((r) => r.id),
        ),
      );
      await assertDroppedTransfers(db, value);
      await assertLeftoverAccount(db, value);
      await writeSettings(db, value);
      return await getSettings();
    },

    async listBalances(filter: { account?: BalanceAccount; savingsAccountId?: number; limit?: number } = {}): Promise<BalanceDto[]> {
      return (await db
              .select()
              .from(balance)
              .where(
                and(
                  filter.account ? eq(balance.account, filter.account) : undefined,
                  filter.savingsAccountId ? eq(balance.savingsAccountId, filter.savingsAccountId) : undefined,
                ),
              )
              .orderBy(...newestCheckpointFirst)
              .limit(filter.limit ?? 100))
        .map(balanceDto);
    },
    /** Every checkpoint of every savings account (no limit), for their history. */
    async listSavingsCheckpoints(): Promise<BalanceDto[]> {
      return (await db.select().from(balance).where(eq(balance.account, "savings")).orderBy(...newestCheckpointFirst)).map(balanceDto);
    },
    /** Not in the future: a checkpoint is a balance seen on the bank. */
    async createBalance(input: BalanceCreate, today: Day): Promise<BalanceDto> {
      const date = input.date ?? isoDay(today);
      assertNotFuture(date, today);
      if (input.savingsAccountId !== undefined) await getSavingsAccount(input.savingsAccountId);
      const row = await one(db
              .insert(balance)
              .values({
                account: input.account,
                savingsAccountId: input.savingsAccountId ?? null,
                amount: toCents(input.amount),
                date,
                time: input.time ?? null,
              })
              .returning());
      return balanceDto(row);
    },
    async deleteBalance(id: number): Promise<void> {
      const row = await first(db.delete(balance).where(eq(balance.id, id)).returning());
      if (!row) notFound("Balance", id);
    },
    reconcile: reconcileAccount,

    async getConfig(): Promise<Config> {
      return {
        settings: await getSettings(),
        incomes: (await db.select().from(income).orderBy(asc(income.id))).map(incomeDto),
        expenses: (await db.select().from(expense).orderBy(asc(expense.id))).map(expenseDto),
        pots: (await db.select().from(pot).orderBy(asc(pot.id))).map(potDto),
      };
    },
    /** Replace every income, expense, pot (when given) and the settings in one transaction. */
    async replaceConfig(config: Config, today: Day): Promise<void> {
      const removed = await db.transaction(async (tx) => {
        const knownIncomes = new Set((await tx.select({ id: income.id }).from(income)).map((r) => r.id));
        const knownExpenses = new Set((await tx.select({ id: expense.id }).from(expense)).map((r) => r.id));
        const potKinds = new Map((await tx.select({ id: pot.id, kind: pot.kind }).from(pot)).map((r) => [r.id, r.kind]));
        const knownPots = new Set(potKinds.keys());
        for (const [index, item] of (config.pots ?? []).entries()) {
          await assertScenarios(item.scenarioIds, `pots[${index}].scenarioIds`);
          if (item.id !== undefined && !knownPots.has(item.id)) {
            throw new HttpError(400, `pots[${index}].id: pot ${item.id} does not exist`);
          }
          if (item.id !== undefined) await assertKindChange(tx, item.id, potKinds.get(item.id)!, item.kind, `pots[${index}].kind`);
        }
        for (const [index, item] of config.incomes.entries()) {
          await assertScenarios(item.scenarioIds, `incomes[${index}].scenarioIds`);
          if (item.id !== undefined && !knownIncomes.has(item.id)) {
            throw new HttpError(400, `incomes[${index}].id: income ${item.id} does not exist`);
          }
        }
        for (const [index, item] of config.expenses.entries()) {
          await assertScenarios(item.scenarioIds, `expenses[${index}].scenarioIds`);
          if (item.id !== undefined && !knownExpenses.has(item.id)) {
            throw new HttpError(400, `expenses[${index}].id: expense ${item.id} does not exist`);
          }
          if (item.id !== undefined) {
            await assertBoundsKeepLinks(
              tx,
              item.id,
              { from: item.from ?? null, until: item.until ?? null },
              `expenses[${index}]: `,
            );
          }
        }

        const dropped = (known: Iterable<number>, items: { id?: number }[]) => {
          const kept = new Set(items.map((item) => item.id));
          return [...known].filter((id) => !kept.has(id));
        };
        const removed = {
          incomes: dropped(knownIncomes, config.incomes),
          expenses: dropped(knownExpenses, config.expenses),
          pots: config.pots ? dropped(knownPots, config.pots) : [],
        };
        await assertDroppedTransfers(tx, config.settings);
        await removeIncomes(tx, removed.incomes, config.settings);
        await removeExpenses(tx, removed.expenses);
        await removePots(tx, removed.pots, "pots: ");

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
          if (id === undefined) await tx.insert(income).values(values);
          else await tx.update(income).set(values).where(eq(income.id, id));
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
          if (id === undefined) await tx.insert(expense).values(values);
          else await tx.update(expense).set(values).where(eq(expense.id, id));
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
            if (id === undefined) await tx.insert(pot).values(values);
            else await tx.update(pot).set(values).where(eq(pot.id, id));
          }
        }

        await assertLeftoverAccount(tx, config.settings, "settings.leftoverAccountId");
        await writeSettings(tx, config.settings);
        return removed;
      });
      log.info("config replaced", { removed });
    },

    async overview(today: Day, window = 31): Promise<Overview> {
      const fixedBalance = await latestBalance("fixed", today);
      const currentBalance = await latestBalance("current", today);
      const input = await planInput();
      const checkpoint = currentBalance && { day: parseDay(currentBalance.date), time: currentBalance.time };
      const { buffer } = await this.potsSummary(today);
      const lines = await planLines("current");
      const toPay = checkpoint ? refundedToPay(input, lines, checkpoint) : [];
      const toBuffer = checkpoint
        ? await bufferMissing(
            { pots: toCents(buffer.pots), toWithdraw: toCents(buffer.toWithdraw) },
            buffer.expected === null ? null : toCents(buffer.expected),
            today,
            checkpoint,
          )
        : 0;
      const owed = currentBalance ? await owedAt(currentBalance, today) : [];
      const byLeftover = await paidByLeftover(today);
      // A saving pot's debt comes back from the buffer once paid, so only the part the pot can't pay lowers free to spend.
      const savingStarts = savingPotStarts(await db.select({ id: pot.id, kind: pot.kind, from: pot.from }).from(pot));
      const fromCurrent = owed.flatMap((row) => {
        const fromPot = toWithdraw([row], [], savingStarts);
        const amount = fromPot === 0 ? row.amount : (byLeftover.debts.get(row.id) ?? 0);
        return amount === 0 ? [] : [{ ...row, amount }];
      });
      log.debug("overview reserves", { owed: owed.map((row) => row.id), toPay: toPay.map((item) => item.expenseId), bufferShort: toBuffer > 0 });
      return buildOverview(input, today, {
        window,
        fixed: fixedBalance && { amount: fixedBalance.amount, date: parseDay(fixedBalance.date) },
        current: currentBalance && {
          amount: currentBalance.amount,
          date: parseDay(currentBalance.date),
          toWithdraw: await toWithdrawAt(currentBalance, byLeftover.spendings),
          early: earlyIncomes(lines, parseDay(currentBalance.date)),
          toPay,
          owed: fromCurrent.map((row) => ({ debtId: row.id, name: row.description, day: parseDay(row.date), amount: row.amount })),
          reserves: await reservesAt(currentBalance, today, owed),
          toBuffer,
          toFixed: checkpoint
            ? (await incomeTransferShortages(checkpoint.day))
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
    async leftoverToSave(today: Day, leftover: number, toDivide: number): Promise<number> {
      const checkpoint = await latestBalance("current", today);
      if (!checkpoint) return 0;
      const start = isoDay(periodAt(mainIncome((await planInput()).incomes)?.cycle, today).start);
      const total = (rows: { date: string; time: string | null; amount: number }[]) =>
        rows
          .filter((row) => row.date < checkpoint.date || checkpoint.time === null || row.time === null || row.time <= checkpoint.time)
          .reduce((sum, row) => sum + row.amount, 0);
      const byLeftover = await paidByLeftover(today);
      const withoutPot = (await db
              .select({ id: spending.id, potId: spending.potId, date: spending.date, time: spending.time, amount: spending.amount })
              .from(spending)
              .where(and(eq(spending.cash, false), gte(spending.date, start), lte(spending.date, checkpoint.date))).orderBy(asc(spending.id)))
        .map((row) => (row.potId === null ? row : { ...row, amount: byLeftover.spendings.get(row.id) ?? 0 }));
      const incomes = await db
              .select({ date: oneOffIncome.date, time: oneOffIncome.time, amount: oneOffIncome.amount })
              .from(oneOffIncome)
              .where(and(gte(oneOffIncome.date, start), lte(oneOffIncome.date, checkpoint.date))).orderBy(asc(oneOffIncome.id));
      const fromSavings = await db
              .select({ date: savingsTransfer.date, time: savingsTransfer.time, amount: savingsTransfer.amount })
              .from(savingsTransfer)
              .where(and(gt(savingsTransfer.amount, 0), gte(savingsTransfer.date, start), lte(savingsTransfer.date, checkpoint.date))).orderBy(asc(savingsTransfer.id));
      const owed = (await owedAt(checkpoint, today))
        .filter((row) => row.date >= start)
        .reduce((sum, row) => sum + (row.potId === null ? row.amount : (byLeftover.debts.get(row.id) ?? 0)), 0);
      return leftoverToSave(leftover, { toDivide, extra: total(incomes) + total(fromSavings), withoutPot: total(withoutPot) + owed });
    },
    /**
     * "Over" as a row next to the running pots, for the termijn of `day` (cents, see `leftover-term.ts`): `spent` are the
     * spendings without a pot that count in it, the same ones Uitgaven lists for `?potje=geen`; `owed` the open debts
     * without a pot. `now` only for the current termijn and with a balance: what an earlier one had isn't kept, and
     * today's balance says nothing about it. `planned`: the plan's leftover per termijn.
     */
    async leftoverTerm(today: Day, day: Day, planned: number): Promise<LeftoverTermSummary> {
      const input = await planInput();
      const cycle = mainIncome(input.incomes)?.cycle;
      const term = periodAt(cycle, day);
      const dates = outingDates(await db.select({ id: outing.id, date: outing.date }).from(outing));
      const counts = (row: { date: string; outingId: number | null }) => within(parseDay(countingDate(row, dates)), term);
      const total = (rows: { amount: number }[]) => rows.reduce((sum, row) => sum + row.amount, 0);
      const spendings = await db.select().from(spending).where(lte(spending.date, isoDay(today))).orderBy(asc(spending.id));
      const debts = await db.select().from(debt).where(lte(debt.date, isoDay(today))).orderBy(asc(debt.id));
      const spent = total(spendings.filter((row) => row.potId === null && counts(row)));
      const owed = total(debts.filter((row) => row.potId === null && row.spendingId === null && counts(row)));
      const checkpoint = await latestBalance("current", today);
      const { current } = await this.overview(today);
      if (!within(today, term) || !checkpoint || !current) {
        log.debug("leftover term without available", { term: isoDay(term.start), checkpoint: checkpoint?.id ?? null });
        return { spent, owed, now: null };
      }

      const savingStarts = savingPotStarts(await db.select({ id: pot.id, kind: pot.kind, from: pot.from }).from(pot));
      // Comes back from the buffer account, so it isn't paid from the current account's money.
      const fromBuffer = (row: { potId: number | null; date: string; amount: number }) =>
        toWithdraw([{ ...row, amount: 1 }], [], savingStarts) !== 0;
      const byLeftover = await paidByLeftover(today);
      const bank = spendings
        .filter((row) => !row.cash)
        .map((row) => (fromBuffer(row) ? { ...row, amount: byLeftover.spendings.get(row.id) ?? 0 } : row));
      const incomes = await db.select().from(oneOffIncome).where(lte(oneOffIncome.date, isoDay(today))).orderBy(asc(oneOffIncome.id));
      const savings = await db.select().from(savingsTransfer).where(lte(savingsTransfer.date, isoDay(today))).orderBy(asc(savingsTransfer.id));
      const cash = (await db
              .select()
              .from(cashMovement)
              .where(and(inArray(cashMovement.kind, ["withdrawal", "deposit"]), lte(cashMovement.date, isoDay(today)))).orderBy(asc(cashMovement.id)))
        .map((row) => ({ ...row, amount: row.kind === "deposit" ? row.amount : -row.amount }));
      const { since } = await reconcileAccount("current", null, term.start, today, today);
      const unplanned = since.filter((change) => change.kind === "unplannedTransfer");
      const later = <T extends { date: string; time: string | null }>(rows: T[]) => rows.filter((row) => !inBalance(row, checkpoint));
      // A debt paid after the balance is in `owed` and its payment in `later(bank)`: count it once.
      const owedIds = new Set(current.owed.map((item) => item.debtId));
      const settled = debts.filter((row) => row.spendingId !== null && owedIds.has(row.id));
      const funds =
        current.free - current.toBuffer - current.toFixed +
        total(settled) - total(later(bank)) +
        total(later(incomes)) + total(later(savings)) + total(later(cash)) + total(unplanned);

      const { pots } = await this.potsSummary(today);
      const result = leftoverTerm({
        planned,
        funds,
        pots: pots.map((row) => ({ potId: row.id, balance: toCents(row.kind === "running" ? row.current.balance : -row.current.fromLeftover) })),
        used: spent + owed,
      });
      log.debug("leftover term", {
        term: isoDay(term.start),
        checkpoint: checkpoint.id,
        later: later(bank).length,
        overspent: result.overspent.map((item) => item.potId),
        short: result.shortfall > 0,
      });
      return { spent, owed, now: result };
    },
    /** Cycle of the real scenario's main income, which sets the termijn (pay period); undefined = calendar months. */
    async periodCycle(): Promise<Cycle | undefined> {
      return mainIncome((await planInput()).incomes)?.cycle;
    },
    /** Income transfers that still miss money today; see `incomeTransferShortages`. */
    async incomeTransferShortages(today: Day): Promise<IncomeTransferShortage[]> {
      return await incomeTransferShortages(today);
    },
    /** Resolved transfers in their saved order. */
    async transfers(today: Day): Promise<TransferLine[]> {
      return resolveTransfers(await planInput(), today);
    },
  };
}

/** "Over" in one termijn, cents; see `leftoverTerm`. */
export interface LeftoverTermSummary {
  spent: number;
  owed: number;
  /** null = not the current termijn or no balance. */
  now: LeftoverTerm | null;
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
