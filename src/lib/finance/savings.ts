import { changePosition, checkpointPosition } from "./balances";
import { isoDay, parseDay, toYMD, type Day } from "./dates";
import type { Savings, SavingsAccountDto, SavingsWithdrawal } from "./schemas";

export interface SavingsSummary {
  /** Planned withdrawals after today, through the end of `until`, by date. Earlier ones are history. */
  withdrawals: SavingsWithdrawal[];
  /** Euros the withdrawals take. */
  reserved: number;
  /** Balance minus reserved; negative when the savings fall short. */
  free: number;
  /** Months from the first spread month (`spreadFirstMonth`) through `until`. */
  months: number;
  /** YYYY-MM of the first of those months, null when there are none. */
  firstMonth: string | null;
  /** Free euros per month, rounded down to the cent; null without months. */
  perMonth: number | null;
}

/** What decides the spread of a scenario: its start date (YYYY-MM-DD, null = now). */
export interface SpreadScenario {
  id: number;
  startDate: string | null;
}

export const monthIndex = (year: number, month: number) => year * 12 + month - 1;
export const monthOfDay = (day: Day) => {
  const { year, month } = toYMD(day);
  return monthIndex(year, month);
};
/** Month index of "YYYY-MM". */
export const parseMonth = (value: string) => {
  const [year, month] = value.split("-").map(Number) as [number, number];
  return monthIndex(year, month);
};
export const monthString = (index: number) => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
const cents = (euros: number) => Math.round(euros * 100);

/**
 * Month index of the first month the savings are spread over: the month after today (this month's budget is
 * already running), or, for a scenario starting later, the first whole month on or after its start date. Before it
 * the account is untouched apart from its planned withdrawals.
 */
export function spreadFirstMonth(today: Day, startDate: string | null = null): number {
  const next = monthOfDay(today) + 1;
  if (!startDate) return next;
  const start = toYMD(parseDay(startDate));
  return Math.max(next, monthIndex(start.year, start.month) + (start.day === 1 ? 0 : 1));
}

/**
 * What the savings can give per month once the planned withdrawals are covered, from `spreadFirstMonth` through
 * `until`. Only withdrawals after today count: what already happened is in the balance as a real transfer.
 * Withdrawals belong to the account, so they count whatever the start date.
 */
export function summarizeSavings(savings: Savings, today: Day, startDate: string | null = null): SavingsSummary {
  const end = `${savings.until}-31`;
  const after = isoDay(today);
  const withdrawals = savings.withdrawals
    .filter((w) => w.date > after && w.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, "nl"));
  const reserved = withdrawals.reduce((total, w) => total + cents(w.amount), 0);
  const free = cents(savings.balance) - reserved;
  const first = spreadFirstMonth(today, startDate);
  const months = Math.max(0, parseMonth(savings.until) - first + 1);
  return {
    withdrawals,
    reserved: reserved / 100,
    free: free / 100,
    months,
    firstMonth: months > 0 ? monthString(first) : null,
    perMonth: months > 0 ? Math.floor(free / months) / 100 : null,
  };
}

/** Items in a scenario: those without scenarios belong to all of them. */
export function inScenario<T extends { scenarioIds: number[] | null }>(items: T[], scenarioId: number): T[] {
  return items.filter((item) => item.scenarioIds === null || item.scenarioIds.includes(scenarioId));
}

/**
 * Euros on the account now: the latest checkpoint plus the transfers after it, ordered as `reconcile` does (a
 * transfer without a time is at the start of its day, a checkpoint without one at the end). Null without a checkpoint.
 */
export function savingsBalance(account: Pick<SavingsAccountDto, "balance" | "transfers">): number | null {
  const checkpoint = account.balance;
  if (!checkpoint) return null;
  const position = checkpointPosition({ day: parseDay(checkpoint.date), time: checkpoint.time });
  const moved = account.transfers
    .filter((t) => changePosition({ day: parseDay(t.date), time: t.time }) > position)
    .reduce((total, t) => total + cents(t.amount), 0);
  return (cents(checkpoint.amount) - moved) / 100;
}

/** The summary of a savings account that is spread (has `until`) and has a balance; null otherwise. */
export function summarizeAccount(account: SavingsAccountDto, today: Day, startDate: string | null = null): SavingsSummary | null {
  const balance = savingsBalance(account);
  if (!account.until || balance === null) return null;
  return summarizeSavings({ balance, until: account.until, withdrawals: account.withdrawals }, today, startDate);
}

/** Euros per month the spread savings accounts of a scenario add (from its start date on), null when none is spread. */
export function savingsPerMonth(accounts: SavingsAccountDto[], scenario: SpreadScenario, today: Day): number | null {
  const amounts = inScenario(accounts, scenario.id).flatMap(
    (account) => summarizeAccount(account, today, scenario.startDate)?.perMonth ?? [],
  );
  return amounts.length ? Math.round(amounts.reduce((total, amount) => total + amount, 0) * 100) / 100 : null;
}
