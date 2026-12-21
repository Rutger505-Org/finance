import { amountAt, type Amounts } from "./amounts";
import type { Day } from "./dates";
import { periodAt, type Period } from "./period";
import { cyclesPerYear } from "./schedule";
import type { Cycle, PotKind } from "./schemas";

/**
 * Pots. Every termijn (pay period of the main income; calendar months without one) that overlaps [from, today] gives
 * a pot one contribution: the amount of its timeline valid on the termijn's first day (a change from a date counts
 * from the first termijn starting on or after it). The termijn containing `from` counts in full, as does the current
 * one; with `until`, the last is the termijn containing it. Spendings linked to a pot come off it.
 * - `saving` (default): a virtual part of the buffer account. Its balance carries over (may go negative), manual
 *   top-ups add to it, the auto buffer transfers move its contributions and its spendings come back from the buffer.
 * - `running`: a budget per termijn paid from the current account; its balance is this termijn's budget minus this
 *   termijn's spendings, nothing carries over and no money moves.
 * All amounts are cents.
 */

export interface PotInput {
  id?: number;
  /** Omitted = saving. */
  kind?: PotKind;
  /** Contribution per termijn. */
  amounts: Amounts;
  from: Day;
  /** Last day of contributions (its termijn counts); null/undefined = no end. */
  until?: Day | null;
}

/** A spending linked to a pot (or not: `potId` null). Negative is money back. */
export interface PotSpending {
  potId: number | null;
  day: Day;
  amount: number;
}

/** Money moved into a saving pot outside the plan. */
export interface PotTopUp {
  potId: number;
  day: Day;
  amount: number;
}

export interface PotTerm extends Period {
  contributed: number;
  toppedUp: number;
  spent: number;
}

export const isSaving = (pot: { kind?: PotKind }): boolean => (pot.kind ?? "saving") === "saving";

export interface PotSummary {
  /** Plan contributions only. */
  contributed: number;
  /** Manual top-ups (saving pots). */
  toppedUp: number;
  spent: number;
  /** Saving: contributed + toppedUp − spent. Running: `current.contributed − current.spent`. */
  balance: number;
  /** The termijn of `today`: its budget (`contributed`), top-ups and spendings through today. */
  current: PotTerm;
  /** Oldest first: from the termijn of `from` (or of the first spending, if earlier) through the current one. */
  perTerm: PotTerm[];
  /** spent / termijnen in `perTerm`; null when there are none. */
  averageSpentPerTerm: number | null;
}

/** Termijnen overlapping [from, until], oldest first; none when `from` is after `until`. */
export function termsBetween(cycle: Cycle | undefined, from: Day, until: Day): Period[] {
  const terms: Period[] = [];
  if (from > until) return terms;
  for (let term = periodAt(cycle, from); term.start <= until; term = periodAt(cycle, term.end + 1)) terms.push(term);
  return terms;
}

/**
 * One contribution per termijn overlapping [from, until] (and the pot's own `until`), dated its first day (or `from`
 * in the first one).
 */
export function potContributions(pot: PotInput, cycle: Cycle | undefined, until: Day): { day: Day; amount: number }[] {
  const last = pot.until == null ? until : Math.min(until, pot.until);
  return termsBetween(cycle, pot.from, last).map((term) => ({
    day: Math.max(term.start, pot.from),
    amount: amountAt(pot.amounts, term.start),
  }));
}

/** Saving: everything through `today`; running: this termijn's budget minus this termijn's spendings. */
export function potBalance(
  pot: PotInput,
  spendings: PotSpending[],
  cycle: Cycle | undefined,
  today: Day,
  topUps: PotTopUp[] = [],
): number {
  return potSummary(pot, spendings, cycle, today, topUps).balance;
}

const total = (items: { amount: number }[]): number => items.reduce((sum, item) => sum + item.amount, 0);
const within = (term: Period) => (item: { day: Day }) => item.day >= term.start && item.day <= term.end;

export function potSummary(
  pot: PotInput,
  spendings: PotSpending[],
  cycle: Cycle | undefined,
  today: Day,
  topUps: PotTopUp[] = [],
): PotSummary {
  const own = spendings.filter((s) => s.potId !== null && s.potId === pot.id && s.day <= today);
  const ownTopUps = isSaving(pot) ? topUps.filter((t) => t.potId === pot.id && t.day <= today) : [];
  const contributions = potContributions(pot, cycle, today);
  const termOf = (term: Period): PotTerm => ({
    ...term,
    contributed: total(contributions.filter(within(term))),
    toppedUp: total(ownTopUps.filter(within(term))),
    spent: total(own.filter(within(term))),
  });
  const first = Math.min(pot.from, ...own.map((s) => s.day), ...ownTopUps.map((t) => t.day));
  const perTerm = termsBetween(cycle, first, today).map(termOf);
  const current = termOf(periodAt(cycle, today));
  const contributed = total(contributions);
  const toppedUp = total(ownTopUps);
  const spent = total(own);
  return {
    contributed,
    toppedUp,
    spent,
    balance: isSaving(pot) ? contributed + toppedUp - spent : current.contributed - current.spent,
    current,
    perTerm,
    averageSpentPerTerm: perTerm.length ? spent / perTerm.length : null,
  };
}

/**
 * Contribution per termijn of the saving pots that contribute in the termijn of `day`: `from` on or before its last
 * day, `until` (if any) on or after its first. Running pots move no money, so they're left out. The pots are the real
 * scenario's active ones.
 */
export function potsPerTerm(pots: PotInput[], cycle: Cycle | undefined, day: Day): number {
  const term = periodAt(cycle, day);
  return pots
    .filter((pot) => isSaving(pot) && pot.from <= term.end && (pot.until == null || pot.until >= term.start))
    .reduce((sum, pot) => sum + amountAt(pot.amounts, term.start), 0);
}

/** Termijnen per year: the main income's cycle, else calendar months. */
export const termsPerYear = (cycle: Cycle | undefined): number => (cycle ? cyclesPerYear(cycle) : 12);

/**
 * Average contribution per month of the pots, counted like expenses in monthly averages: a pot whose `until` is
 * before `today` counts 0, a future `from` already counts. Each at its amount in the termijn of `today`. In the unit
 * of `amounts` (cents or euros).
 */
export function potsPerMonth(pots: PotInput[], cycle: Cycle | undefined, today: Day): number {
  const start = periodAt(cycle, today).start;
  const perTerm = pots
    .filter((pot) => pot.until == null || pot.until >= today)
    .reduce((sum, pot) => sum + amountAt(pot.amounts, start), 0);
  return (perTerm * termsPerYear(cycle)) / 12;
}

/** Ids of the saving pots among `pots`. */
export const savingPotIds = (pots: { id: number; kind?: PotKind }[]): Set<number> =>
  new Set(pots.filter(isSaving).map((pot) => pot.id));

/**
 * Saving-pot purchases not yet moved back from the buffer to the current account: Σ spendings of the pots in
 * `savingPots` − Σ buffer withdrawals. Running-pot spendings were paid from the current account for good. Negative
 * when more was withdrawn than spent.
 */
export function toWithdraw(
  spendings: { potId: number | null; amount: number }[],
  withdrawals: { amount: number }[],
  savingPots: ReadonlySet<number>,
): number {
  return total(spendings.filter((s) => s.potId !== null && savingPots.has(s.potId))) - total(withdrawals);
}

/**
 * Spendings that should have had a pot: no `potId` and paid (`date`, not the counting date) on or after `potsFrom`.
 * None when `potsFrom` is null. Dates YYYY-MM-DD.
 */
export function withoutPot<T extends { potId: number | null; date: string }>(spendings: T[], potsFrom: string | null): T[] {
  if (potsFrom === null) return [];
  return spendings.filter((s) => s.potId === null && s.date >= potsFrom);
}
