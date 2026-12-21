import { amountAt, type Amounts } from "./amounts";
import type { Day } from "./dates";
import { periodAt, type Period } from "./period";
import { cyclesPerYear } from "./schedule";
import type { Cycle } from "./schemas";

/**
 * Pots: virtual parts of the buffer account. Every termijn (pay period of the main income; calendar months
 * without one) that overlaps [from, today] gives a pot one contribution: the amount of its timeline valid on the
 * termijn's first day (a change from a date counts from the first termijn starting on or after it). The termijn
 * containing `from` counts in full, as does the current one; with `until`, the last is the termijn containing it.
 * Spendings linked to a pot come off it. All amounts are cents.
 */

export interface PotInput {
  id?: number;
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

export interface PotTerm extends Period {
  contributed: number;
  spent: number;
}

export interface PotSummary {
  contributed: number;
  spent: number;
  /** contributed − spent. */
  balance: number;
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

/** Contributions through the termijn of `today` minus the pot's spendings through `today`. */
export function potBalance(pot: PotInput, spendings: PotSpending[], cycle: Cycle | undefined, today: Day): number {
  return potSummary(pot, spendings, cycle, today).balance;
}

export function potSummary(
  pot: PotInput,
  spendings: PotSpending[],
  cycle: Cycle | undefined,
  today: Day,
): PotSummary {
  const own = spendings.filter((s) => s.potId !== null && s.potId === pot.id && s.day <= today);
  const contributions = potContributions(pot, cycle, today);
  const first = Math.min(pot.from, ...own.map((s) => s.day));
  const perTerm = termsBetween(cycle, first, today).map(
    (term): PotTerm => ({
      ...term,
      contributed: contributions
        .filter((c) => c.day >= term.start && c.day <= term.end)
        .reduce((total, c) => total + c.amount, 0),
      spent: own.filter((s) => s.day >= term.start && s.day <= term.end).reduce((total, s) => total + s.amount, 0),
    }),
  );
  const contributed = contributions.reduce((total, c) => total + c.amount, 0);
  const spent = own.reduce((total, s) => total + s.amount, 0);
  return {
    contributed,
    spent,
    balance: contributed - spent,
    perTerm,
    averageSpentPerTerm: perTerm.length ? spent / perTerm.length : null,
  };
}

/**
 * Contribution per termijn of the pots that contribute in the termijn of `day`: `from` on or before its last day,
 * `until` (if any) on or after its first. The pots are the real scenario's active ones.
 */
export function potsPerTerm(pots: PotInput[], cycle: Cycle | undefined, day: Day): number {
  const term = periodAt(cycle, day);
  return pots
    .filter((pot) => pot.from <= term.end && (pot.until == null || pot.until >= term.start))
    .reduce((total, pot) => total + amountAt(pot.amounts, term.start), 0);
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
    .reduce((total, pot) => total + amountAt(pot.amounts, start), 0);
  return (perTerm * termsPerYear(cycle)) / 12;
}

/**
 * Pot purchases not yet moved back from the buffer to the current account: Σ pot spendings − Σ buffer withdrawals.
 * Negative when more was withdrawn than spent.
 */
export function toWithdraw(spendings: { potId: number | null; amount: number }[], withdrawals: { amount: number }[]): number {
  const spent = spendings.filter((s) => s.potId !== null).reduce((total, s) => total + s.amount, 0);
  return spent - withdrawals.reduce((total, w) => total + w.amount, 0);
}
