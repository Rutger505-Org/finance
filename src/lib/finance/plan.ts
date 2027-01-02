import { amountAt, highestFrom, type Amounts } from "./amounts";
import type { Day } from "./dates";
import type { EarlyIncome, Owed, PotReserve, ToPay } from "./leftover";
import { mainIncome } from "./period";
import { potsPerTerm, termsPerYear, type PotInput } from "./pots";
import {
  cyclesPerYear,
  endedBefore,
  filterBounds,
  nextOccurrence,
  nextOccurrenceWithin,
  occurrencesBetween,
} from "./schedule";
import type { Account, Cycle, TransferAccount } from "./schemas";

/** Look this far ahead so every yearly expense is covered at least once. */
const HORIZON_DAYS = 2 * 366;

/** All amounts in this module are cents. Item amounts are timelines: each occurrence takes the amount valid on its day. */
export interface PlanIncome {
  id?: number;
  name: string;
  amounts: Amounts;
  cycle: Cycle;
  main: boolean;
}

export interface PlanExpense {
  id?: number;
  name: string;
  note?: string | null;
  amounts: Amounts;
  cycle: Cycle;
  account: Account;
  /** Inclusive bounds; every movement whose own day falls outside is left out. Null = unbounded. */
  from?: Day | null;
  until?: Day | null;
}

export interface PlanTransfer {
  name: string;
  cycle: Cycle;
  /** A timeline in cents, "auto", or the whole amount of the income with that id. */
  amount: Amounts | "auto" | { income: number };
  /** Omitted: the fixed-costs account. */
  account?: TransferAccount;
}

export interface PlanInput {
  incomes: PlanIncome[];
  expenses: PlanExpense[];
  transfers: PlanTransfer[];
  /** Active pots; the saving pots' contributions are what the auto buffer transfers move. */
  pots?: PotInput[];
}

export interface TransferLine {
  name: string;
  cycle: Cycle;
  /** Per transfer, resolved for its next occurrence. */
  amount: number;
  /** Fixed and income transfers: the timeline each occurrence takes its amount from. Auto: one amount for all. */
  amounts?: Amounts;
  source: "auto" | "fixed" | "income";
  /** Where it goes: the fixed-costs or the buffer account. */
  account: TransferAccount;
  /** Name of the linked income. */
  income?: string;
  next: Day;
}

export interface BalanceInput {
  amount: number;
  date: Day;
}

export interface ExpenseLine {
  id?: number;
  name: string;
  note: string | null;
  account: Account;
  /** Valid on the next due day (today when none is left). */
  amount: number;
  /** Money that should be in the fixed-costs account for this expense at the end of today. */
  reserved: number;
  /** Average per month, at the highest amount from today on (a known rise is saved up for). */
  monthly: number;
  /** Null when no due day is left before `until`. */
  nextDue: Day | null;
}

/**
 * - income: arrives on the current account
 * - transfer: current → fixed-costs account
 * - buffer: current → buffer account (a transfer with account "buffer")
 * - charge: direct debit from the fixed-costs account
 * - refund: fixed-costs → current account, the day before an expense paid from the current account
 */
export type MovementKind = "income" | "transfer" | "buffer" | "charge" | "refund";

export interface Movement {
  day: Day;
  name: string;
  amount: number;
  kind: MovementKind;
  /** Income id (income) or expense id (charge, refund), when known. Transfers are known by name. */
  itemId?: number;
}

export interface Overview {
  today: Day;
  expenses: ExpenseLine[];
  /** Required balance of the fixed-costs account at the end of today. */
  target: number;
  /** Sorted by next date. */
  transfers: TransferLine[];
  upcoming: Movement[];
  window: number;
  nextIncomes: Movement[];
  /** Average per month; `costs` is what the transfers must cover. */
  /** Average per month; `transfer` to the fixed-costs account, `buffer` to the buffer account (pots). */
  monthly: { income: number; costs: number; transfer: number; buffer: number };
  fixed?: {
    balance: number;
    date: Day;
    /** Balance projected to the end of today with the planned movements since `date`. */
    expected: number;
    difference: number;
  };
  current?: {
    balance: number;
    date: Day;
    /** First day of the next period: the next payment of the main income. */
    periodEnd?: Day;
    daysLeft?: number;
    additions: Movement[];
    deductions: Movement[];
    /**
     * Pot spendings through the balance's day not yet moved back from the buffer account: added to free to spend,
     * so a pot purchase doesn't eat into it.
     */
    toWithdraw: number;
    /** Income of the next period already in the balance: not free yet. */
    early: EarlyIncome[];
    /** Refunds in the balance whose expense isn't paid yet (see `refundedToPay`): not free. */
    toPay: ToPay[];
    /** Debts whose payment isn't in the balance yet: not free. */
    owed: Owed[];
    free: number;
    perDay?: number;
    /** What the running pots still hold of this termijn (see `runningReserves`). */
    reserves: PotReserve[];
    /** What the buffer account misses as of the balance and no planned transfer brings: still to be moved there. */
    toBuffer: number;
    /** Received income as of the balance that its transfer to the fixed-costs account didn't move yet. */
    toFixed: number;
    /** free − Σ reserves − toBuffer − toFixed: no destination, goes to the savings account of the settings. Negative = the plan doesn't fit. */
    leftover: number;
  };
  warnings: string[];
}

export interface OverviewOptions {
  fixed?: BalanceInput;
  /** `toWithdraw`, `early` (all income paid before its day), `toPay`, `owed`, `reserves`, `toBuffer`, `toFixed`: see `Overview.current`; default 0 and none. */
  current?: BalanceInput & { toWithdraw?: number; early?: EarlyIncome[]; toPay?: ToPay[]; owed?: Owed[]; reserves?: PotReserve[]; toBuffer?: number; toFixed?: number };
  /** Days of upcoming movements to list. */
  window: number;
}

/**
 * Smallest starting balance so that, with this expense's share of each
 * transfer, its own envelope never goes negative. A charge on a transfer day
 * is counted before the transfer arrives.
 */
export function reserveNeeded(
  charges: { day: Day; amount: number }[],
  transfers: { day: Day; share: number }[],
): number {
  const events = [
    ...charges.map(({ day, amount }) => ({ day, delta: amount, order: 0 })),
    ...transfers.map(({ day, share }) => ({ day, delta: -share, order: 1 })),
  ].sort((a, b) => a.day - b.day || a.order - b.order);

  let balance = 0;
  let needed = 0;
  for (const event of events) {
    balance += event.delta;
    needed = Math.max(needed, balance);
  }
  return needed;
}

const perYear = (amount: number, cycle: Cycle) => amount * cyclesPerYear(cycle);

/** Yearly need of an expense looking forward: its highest amount from `today` through `until`. */
const expensePerYear = (expense: PlanExpense, today: Day) =>
  perYear(highestFrom(expense.amounts, today, expense.until), expense.cycle);

/** Expenses that still count in averages and transfers on `today`: not ended (a future `from` still counts). */
export const runningExpenses = (expenses: PlanExpense[], today: Day) =>
  expenses.filter((expense) => !endedBefore(expense, today));

/**
 * What the transfers must cover per year: every active expense that hasn't ended before `today`, each at its
 * highest amount from today on, so a known rise is saved up for.
 */
export function neededPerYear(input: Pick<PlanInput, "expenses">, today: Day): number {
  return runningExpenses(input.expenses, today).reduce((total, expense) => total + expensePerYear(expense, today), 0);
}

/**
 * What the buffer transfers must move per year: the saving pots' contributions per termijn times termijnen per year.
 * Running pots are paid from the current account.
 */
export function bufferNeededPerYear(input: PlanInput, today: Day): number {
  const cycle = mainIncome(input.incomes)?.cycle;
  return potsPerTerm(input.pots ?? [], cycle, today) * termsPerYear(cycle);
}

/**
 * The amount of every transfer. Fixed amounts and linked incomes count first;
 * the auto transfers split what is left of the yearly need, the same amount
 * per transfer, rounded up to the cent. A linked income that is missing or
 * inactive gives 0. Per account: the fixed-costs account's need is its
 * expenses, the buffer account's the saving pots' contributions.
 */
export function resolveTransfers(input: PlanInput, today: Day): TransferLine[] {
  const incomes = new Map(input.incomes.flatMap((income) => (income.id === undefined ? [] : [[income.id, income]])));
  const lines = input.transfers.map((transfer): TransferLine => {
    const next = nextOccurrence(transfer.cycle, today - 1);
    const base = { name: transfer.name, cycle: transfer.cycle, account: transfer.account ?? "fixed", next };
    if (transfer.amount === "auto") return { ...base, amount: 0, source: "auto" };
    if (Array.isArray(transfer.amount)) {
      const amounts = transfer.amount;
      return { ...base, amount: amountAt(amounts, next), amounts, source: "fixed" };
    }
    const income = incomes.get(transfer.amount.income);
    const amounts = income?.amounts ?? [{ from: null, amount: 0 }];
    return { ...base, amount: amountAt(amounts, next), amounts, source: "income", income: income?.name };
  });

  const needed: Record<TransferAccount, () => number> = {
    fixed: () => neededPerYear(input, today),
    buffer: () => bufferNeededPerYear(input, today),
  };
  for (const account of ["fixed", "buffer"] as const) {
    const own = lines.filter((line) => line.account === account);
    const autos = own.filter((line) => line.source === "auto");
    if (!autos.length) continue;
    const covered = own.reduce((total, line) => total + perYear(line.amount, line.cycle), 0);
    const autoPerYear = autos.reduce((total, line) => total + cyclesPerYear(line.cycle), 0);
    const rest = Math.max(0, needed[account]() - covered);
    const auto = Math.ceil(rest / autoPerYear);
    for (const line of autos) line.amount = auto;
  }
  return lines;
}

/**
 * Days in (after, until] on which an expense's money leaves the fixed-costs
 * account: the due date for a direct debit, the day before for an expense paid
 * from the current account (the bank moves it back a day early). Days outside the expense's bounds are left
 * out, each checked on its own: a refund the day before `from` is out, the payment on `from` in.
 */
export function outflowDays(expense: PlanExpense, after: Day, until: Day): Day[] {
  const days =
    expense.account === "fixed"
      ? occurrencesBetween(expense.cycle, after, until)
      : occurrencesBetween(expense.cycle, after + 1, until + 1).map((day) => day - 1);
  return filterBounds(days, expense);
}

/** Like {@link outflowDays}, each with the amount valid on its due day. */
export const outflows = (expense: PlanExpense, after: Day, until: Day): { day: Day; amount: number }[] =>
  outflowDays(expense, after, until).map((day) => ({
    day,
    amount: amountAt(expense.amounts, expense.account === "fixed" ? day : day + 1),
  }));

/** Due days of an expense in (after, until] within its bounds. */
export const dueDays = (expense: PlanExpense, after: Day, until: Day): Day[] =>
  filterBounds(occurrencesBetween(expense.cycle, after, until), expense);

/** Every planned movement in (after, until], sorted by day. */
export function movementsBetween(input: PlanInput, after: Day, until: Day): Movement[] {
  const transfers = resolveTransfers(input, after + 1);
  const movements: Movement[] = [
    ...input.incomes.flatMap((income) =>
      occurrencesBetween(income.cycle, after, until).map((day): Movement => ({
        day,
        name: income.name,
        amount: amountAt(income.amounts, day),
        kind: "income",
        itemId: income.id,
      })),
    ),
    ...transfers.flatMap((transfer) =>
      occurrencesBetween(transfer.cycle, after, until)
        .map(
          (day): Movement => ({
            day,
            name: transfer.name,
            amount: transfer.amounts ? amountAt(transfer.amounts, day) : transfer.amount,
            kind: transfer.account === "buffer" ? "buffer" : "transfer",
          }),
        )
        .filter((movement) => movement.amount > 0),
    ),
    ...input.expenses.flatMap((expense) =>
      outflows(expense, after, until).map(({ day, amount }): Movement => ({
        day,
        name: expense.name,
        amount,
        kind: expense.account === "fixed" ? "charge" : "refund",
        itemId: expense.id,
      })),
    ),
  ];
  const order: Record<MovementKind, number> = { income: 0, transfer: 1, buffer: 2, charge: 3, refund: 4 };
  return movements.sort(
    (a, b) => a.day - b.day || order[a.kind] - order[b.kind] || a.name.localeCompare(b.name),
  );
}

const sum = (items: { amount: number }[]) => items.reduce((total, m) => total + m.amount, 0);

export function buildOverview(input: PlanInput, today: Day, options: OverviewOptions): Overview {
  const warnings: string[] = [];
  const horizon = today + HORIZON_DAYS;
  const transfers = resolveTransfers(input, today);
  // Only the transfers to the fixed-costs account carry expenses.
  const fixedTransfers = transfers.filter((t) => t.account === "fixed");
  const transferredPerYear = fixedTransfers.reduce((total, t) => total + perYear(t.amount, t.cycle), 0);
  const bufferPerYear = transfers
    .filter((t) => t.account === "buffer")
    .reduce((total, t) => total + perYear(t.amount, t.cycle), 0);
  const needed = neededPerYear(input, today);
  // Every transfer carries the same fraction of each expense as of all
  // transferred money; anything above the need is buffer.
  const share = (amount: number) => (transferredPerYear > 0 ? amount / transferredPerYear : 0);
  const transferDays = fixedTransfers.flatMap((t) =>
    occurrencesBetween(t.cycle, today, horizon).map((day) => ({ day, fraction: share(t.amount) })),
  );

  // An expense that ended before today has nothing left to reserve or average.
  const expenses = runningExpenses(input.expenses, today).map((expense): ExpenseLine => {
    const yearly = expensePerYear(expense, today);
    const shares = transferDays.map(({ day, fraction }) => ({ day, share: yearly * fraction }));
    const nextDue = nextOccurrenceWithin(expense.cycle, today - 1, expense);
    return {
      id: expense.id,
      name: expense.name,
      note: expense.note ?? null,
      account: expense.account,
      amount: amountAt(expense.amounts, nextDue ?? today),
      monthly: yearly / 12,
      reserved: Math.round(reserveNeeded(outflows(expense, today, horizon), shares)),
      nextDue,
    };
  });

  const target = expenses.reduce((total, line) => total + line.reserved, 0);
  // 1 cent per year of slack for rounding.
  if (transferredPerYear + 1 < needed) {
    warnings.push(
      `De overboekingen zijn te laag: er is gemiddeld ${(needed / 1200).toFixed(2)} euro per maand nodig, je boekt ${(transferredPerYear / 1200).toFixed(2)} euro over.`,
    );
  }
  const bufferNeeded = bufferNeededPerYear(input, today);
  if (bufferPerYear + 1 < bufferNeeded) {
    warnings.push(
      `De overboekingen naar de buffer zijn te laag: de spaarpotjes krijgen gemiddeld ${(bufferNeeded / 1200).toFixed(2)} euro per maand, je boekt ${(bufferPerYear / 1200).toFixed(2)} euro over.`,
    );
  }
  for (const transfer of transfers) {
    if (transfer.source === "income" && transfer.income === undefined) {
      warnings.push(`Overboeking "${transfer.name}" hangt aan een inkomen dat niet (meer) actief is, dus 0 euro.`);
    }
  }

  const overview: Overview = {
    today,
    expenses,
    target,
    transfers: [...transfers].sort((a, b) => a.next - b.next || a.name.localeCompare(b.name)),
    upcoming: movementsBetween(input, today - 1, today + options.window),
    window: options.window,
    nextIncomes: input.incomes
      .map((income): Movement => {
        const day = nextOccurrence(income.cycle, today - 1);
        return { day, name: income.name, amount: amountAt(income.amounts, day), kind: "income" };
      })
      .sort((a, b) => a.day - b.day),
    monthly: {
      income: input.incomes.reduce(
        (total, income) => total + (amountAt(income.amounts, today) * cyclesPerYear(income.cycle)) / 12,
        0,
      ),
      costs: expenses.reduce((total, line) => total + line.monthly, 0),
      transfer: transferredPerYear / 12,
      buffer: bufferPerYear / 12,
    },
    warnings,
  };

  if (options.fixed) {
    // The fixed-costs account only moves as planned, so its balance can be
    // projected from the last known value.
    const { amount, date } = options.fixed;
    const since = movementsBetween(input, date, today);
    const expected =
      amount +
      sum(since.filter((m) => m.kind === "transfer")) -
      sum(since.filter((m) => m.kind === "charge" || m.kind === "refund"));
    overview.fixed = { balance: amount, date, expected, difference: expected - target };
  }

  if (options.current) {
    const { amount, date, toWithdraw = 0, early: paidEarly = [], toPay = [], owed = [], reserves = [], toBuffer = 0, toFixed = 0 } = options.current;
    const main = mainIncome(input.incomes);
    const periodEnd = main ? nextOccurrence(main.cycle, today) : undefined;
    // Refunds are not counted: that money is already spent on its expense, or still has to be (`toPay`). Pot purchases still to come back
    // from the buffer account are: they aren't spent from free money.
    const movements = movementsBetween(input, date, periodEnd === undefined ? today : periodEnd - 1);
    const additions = movements.filter(
      (m) => m.kind === "income" && !paidEarly.some((income) => income.incomeId === m.itemId && income.day === m.day),
    );
    const early = paidEarly.filter((income) => periodEnd !== undefined && income.day >= periodEnd);
    const deductions = movements.filter((m) => m.kind === "transfer" || m.kind === "buffer");
    const free = amount + sum(additions) - sum(deductions) + toWithdraw - sum(early) - sum(toPay) - sum(owed);
    const leftover = free - sum(reserves) - toBuffer - toFixed;
    overview.current = { balance: amount, date, additions, deductions, toWithdraw, early, toPay, owed, free, reserves, toBuffer, toFixed, leftover };
    if (periodEnd !== undefined) {
      const daysLeft = periodEnd - today;
      Object.assign(overview.current, { periodEnd, daysLeft, perDay: free / daysLeft });
    }
  }

  return overview;
}
