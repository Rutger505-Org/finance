import { amountAt, type Amounts } from "./amounts";
import type { Day } from "./dates";
import { periodAt, type Period } from "./period";
import { cyclesPerYear } from "./schedule";
import type { Cycle, PotKind } from "./schemas";
import { countingDate, type OutingDates } from "./spending";

/**
 * Pots. Every termijn (pay period of the main income; calendar months without one) that overlaps [from, today] gives
 * a pot one contribution: the amount of its timeline valid on the termijn's first day (a change from a date counts
 * from the first termijn starting on or after it). The termijn containing `from` counts in full, as does the current
 * one; with `until`, the last is the termijn containing it. Spendings linked to a pot come off it, once paid, in the
 * termijn of their payment date (saving) or counting day (running), see `potDate`. A spending paid before the pot's `from` is history (old spendings
 * assigned in bulk): it counts in the pot's trend and estimate (`trends.ts`), not in its balance, termijnen or to
 * withdraw, since that money never went through the pot.
 * - `saving` (default): a virtual part of the buffer account. Its balance carries over and never goes below 0: what it
 *   can't pay is paid by "Over" of that termijn (`overspendings`), so pots never borrow from each other. Manual top-ups add to it, the auto buffer transfers move its contributions and its spendings come back from the buffer.
 * - `running`: a budget per termijn paid from the current account; its balance is this termijn's budget minus this
 *   termijn's spendings, nothing carries over and no money moves. Within a termijn it rolls over week to week
 *   (`potWeeks`).
 * All amounts are cents.
 */

export interface PotInput {
  id?: number;
  /** Omitted = saving. */
  kind?: PotKind;
  /** Gets no contributions now, so what it held isn't known: its balance may go below 0 and "Over" pays nothing. */
  paused?: boolean;
  /** Contribution per termijn. */
  amounts: Amounts;
  from: Day;
  /** Last day of contributions (its termijn counts); null/undefined = no end. */
  until?: Day | null;
}

/**
 * A spending linked to a pot (or not: `potId` null). Negative is money back. `day` is its counting day (`countingDate`:
 * the outing's day for an outing spending), `paid` its payment date (default `day`): it exists from `paid` on, and a
 * saving pot counts it on that day.
 */
export interface PotSpending {
  potId: number | null;
  day: Day;
  paid?: Day;
  amount: number;
}

/** Money moved into a saving pot outside the plan. */
export interface PotTopUp {
  potId: number;
  day: Day;
  amount: number;
}

/**
 * A calendar week (Monday–Sunday) of a running pot, cut to the termijn: the edge weeks of a termijn are partial.
 * `budget` is the termijn budget pro rata by the week's days inside the termijn; `available` rolls over within the
 * termijn: budgets of weeks 1..N − spent in weeks 1..N.
 */
export interface PotWeek extends Period {
  budget: number;
  spent: number;
  /** budget − spent of this week alone. */
  difference: number;
  available: number;
}

export interface PotTerm extends Period {
  /** Planned: the amount valid on the termijn's first day; 0 when the pot doesn't contribute in it. */
  contributed: number;
  toppedUp: number;
  /** Spendings counting in the termijn (saving: by payment date; running: by counting day). */
  spent: number;
  /** contributed + toppedUp − spent: what the termijn added to (positive) or took from the pot. */
  difference: number;
  /** Saving: part of `spent` the pot couldn't pay, paid by "Over" of this termijn. Running: 0, its shortage is `balance`. */
  fromLeftover: number;
  /** Saving: the pot's balance at the termijn's end (carried over). Running: `difference`. */
  balance: number;
  /** Running pots: the calendar weeks of the termijn; saving pots: none. */
  weeks: PotWeek[];
}

export const isSaving = (pot: { kind?: PotKind }): boolean => (pot.kind ?? "saving") === "saving";

/**
 * The date (YYYY-MM-DD) a spending comes off its pot. Saving: when it was paid, the saved money is gone then, even for
 * an outing months later. Running: its counting date, the budget is for that termijn's outings.
 */
export const potDate = (
  pot: { kind?: PotKind },
  line: { date: string; outingId: number | null },
  outings: OutingDates,
): string => (isSaving(pot) ? line.date : countingDate(line, outings));

export interface PotSummary {
  /** Plan contributions only. */
  contributed: number;
  /** Manual top-ups (saving pots). */
  toppedUp: number;
  /** Every spending paid through today, also those counting in a later termijn. */
  spent: number;
  /** Running: part of `spent` paid already but counting after the current termijn (a ticket for a later outing). */
  prepaid: number;
  /** Saving: part of `spent` that "Over" paid. Running: 0. */
  fromLeftover: number;
  /** Saving: contributed + toppedUp − spent + fromLeftover. Running: `current.balance`. */
  balance: number;
  /** The termijn of `today`. */
  current: PotTerm;
  /** Oldest first: from the termijn of `from` (or of the first spending, if earlier) through the current one. */
  perTerm: PotTerm[];
  /** Spent per termijn in `perTerm` on average; null when there are none. */
  averageSpentPerTerm: number | null;
}

/** Termijnen overlapping [from, until], oldest first; none when `from` is after `until`. */
export function termsBetween(cycle: Cycle | undefined, from: Day, until: Day): Period[] {
  const terms: Period[] = [];
  if (from > until) return terms;
  for (let term = periodAt(cycle, from); term.start <= until; term = periodAt(cycle, term.end + 1)) terms.push(term);
  return terms;
}

/** The pot's planned amount for `term`: the amount valid on its first day if the pot contributes in it, else 0. */
export function termBudget(pot: PotInput, term: Period): number {
  const contributes = pot.from <= term.end && (pot.until == null || pot.until >= term.start);
  return contributes ? amountAt(pot.amounts, term.start) : 0;
}

/**
 * One contribution per termijn overlapping [from, until] (and the pot's own `until`), dated its first day (or `from`
 * in the first one).
 */
export function potContributions(pot: PotInput, cycle: Cycle | undefined, until: Day): { day: Day; amount: number }[] {
  const last = pot.until == null ? until : Math.min(until, pot.until);
  return termsBetween(cycle, pot.from, last).map((term) => ({
    day: Math.max(term.start, pot.from),
    amount: termBudget(pot, term),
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

/** Monday of the week containing `day` (day 0, 1970-01-01, was a Thursday). */
const mondayOf = (day: Day): Day => day - ((((day + 3) % 7) + 7) % 7);

/** The calendar weeks (Monday–Sunday) overlapping `term`, cut to it. */
export function termWeeks(term: Period): Period[] {
  const weeks: Period[] = [];
  for (let monday = mondayOf(term.start); monday <= term.end; monday += 7) {
    weeks.push({ start: Math.max(monday, term.start), end: Math.min(monday + 6, term.end) });
  }
  return weeks;
}

/**
 * Week budgets and rollover of a running pot in `term`. Budgets are rounded on the running total, so the weeks add up
 * to `budget` exactly.
 */
export function potWeeks(term: Period, budget: number, spendings: { day: Day; amount: number }[]): PotWeek[] {
  const days = term.end - term.start + 1;
  let budgeted = 0;
  let spentSoFar = 0;
  return termWeeks(term).map((week) => {
    const through = Math.round((budget * (week.end - term.start + 1)) / days);
    const weekBudget = through - budgeted;
    budgeted = through;
    const spent = total(spendings.filter(within(week)));
    spentSoFar += spent;
    return {
      ...week,
      budget: weekBudget,
      spent,
      difference: weekBudget - spent,
      available: budgeted - spentSoFar,
    };
  });
}

interface PotRecords<T extends PotSpending = PotSpending> {
  /** The pot's own spendings and top-ups that exist by today. */
  spendings: T[];
  topUps: PotTopUp[];
}

function ownRecords<T extends PotSpending>(pot: PotInput, spendings: T[], topUps: PotTopUp[], today: Day): PotRecords<T> {
  const own = spendings.filter(
    (s) => s.potId !== null && s.potId === pot.id && (s.paid ?? s.day) <= today && (s.paid ?? s.day) >= pot.from,
  );
  return {
    spendings: isSaving(pot) ? own.map((s) => ({ ...s, day: s.paid ?? s.day })) : own,
    topUps: isSaving(pot) ? topUps.filter((t) => t.potId === pot.id && t.day <= today) : [],
  };
}

/** Per spending of a saving pot the part (> 0) the pot couldn't pay; see `overspendings`. */
function overspent<T extends PotSpending>(pot: PotInput, cycle: Cycle | undefined, today: Day, own: PotRecords<T>): { spending: T; day: Day; amount: number }[] {
  if (!isSaving(pot) || pot.paused) return [];
  const parts: { spending: T; day: Day; amount: number }[] = [];
  let left = 0;
  for (const term of termsBetween(cycle, pot.from, today)) {
    const spendings = own.spendings.filter(within(term)).sort((a, b) => a.day - b.day);
    const back = -total(spendings.filter((s) => s.amount < 0));
    left += termBudget(pot, term) + total(own.topUps.filter(within(term))) + back;
    for (const spending of spendings.filter((s) => s.amount > 0)) {
      const paid = Math.min(spending.amount, left);
      left -= paid;
      if (paid < spending.amount) parts.push({ spending, day: spending.day, amount: spending.amount - paid });
    }
  }
  return parts;
}

/**
 * What saving pots couldn't pay: a pot pays its spendings in the order they were paid until it is empty, the rest comes
 * from "Over" of that termijn (and so stays on the current account's bill instead of coming back from the buffer). All
 * of a termijn's contribution, top-ups and money back count for the whole termijn: a top-up later in it still pays.
 * The next termijn starts from 0, its contribution doesn't repay anything. Only the spendings with such a part.
 */
export function overspendings<T extends PotSpending>(
  pots: PotInput[],
  spendings: T[],
  cycle: Cycle | undefined,
  today: Day,
  topUps: PotTopUp[] = [],
): { spending: T; amount: number }[] {
  return pots.flatMap((pot) =>
    overspent(pot, cycle, today, ownRecords(pot, spendings, topUps, today)).map(({ spending, amount }) => ({ spending, amount })),
  );
}

function termOf(pot: PotInput, cycle: Cycle | undefined, today: Day, own: PotRecords, term: Period): PotTerm {
  // A termijn under way counts the pot only once it has started; a later termijn shows what is planned for it.
  const contributed = term.start <= today && pot.from > today ? 0 : termBudget(pot, term);
  const toppedUp = total(own.topUps.filter(within(term)));
  const termSpendings = own.spendings.filter(within(term));
  const spent = total(termSpendings);
  const difference = contributed + toppedUp - spent;
  if (!isSaving(pot)) {
    return { ...term, contributed, toppedUp, spent, difference, fromLeftover: 0, balance: difference, weeks: potWeeks(term, contributed, termSpendings) };
  }
  const before = (item: { day: Day }) => item.day < term.start;
  const plannedBefore = total(potContributions(pot, cycle, term.start - 1));
  const parts = overspent(pot, cycle, today, own);
  const fromLeftover = total(parts.filter(within(term)));
  const carried = plannedBefore + total(own.topUps.filter(before)) - total(own.spendings.filter(before)) + total(parts.filter(before));
  return { ...term, contributed, toppedUp, spent, difference, fromLeftover, balance: carried + difference + fromLeftover, weeks: [] };
}

/**
 * Planned vs actual of one pot in `term` (any termijn: past, current or later). Spendings count on their pot's
 * day (`potDate`) and only once paid (by `today`); a later termijn shows its planned amount and what was paid for it already.
 */
export function potTerm(
  pot: PotInput,
  spendings: PotSpending[],
  cycle: Cycle | undefined,
  today: Day,
  term: Period,
  topUps: PotTopUp[] = [],
): PotTerm {
  return termOf(pot, cycle, today, ownRecords(pot, spendings, topUps, today), term);
}

export function potSummary(
  pot: PotInput,
  spendings: PotSpending[],
  cycle: Cycle | undefined,
  today: Day,
  topUps: PotTopUp[] = [],
): PotSummary {
  const own = ownRecords(pot, spendings, topUps, today);
  const currentTerm = periodAt(cycle, today);
  const first = Math.min(pot.from, ...own.spendings.map((s) => s.day), ...own.topUps.map((t) => t.day));
  const perTerm = termsBetween(cycle, first, today).map((term) => termOf(pot, cycle, today, own, term));
  const current = termOf(pot, cycle, today, own, currentTerm);
  const contributed = total(potContributions(pot, cycle, today));
  const toppedUp = total(own.topUps);
  const spent = total(own.spendings);
  const prepaid = total(own.spendings.filter((s) => s.day > currentTerm.end));
  const fromLeftover = total(overspent(pot, cycle, today, own));
  return {
    contributed,
    toppedUp,
    spent,
    prepaid,
    fromLeftover,
    balance: isSaving(pot) ? contributed + toppedUp - spent + fromLeftover : current.balance,
    current,
    perTerm,
    averageSpentPerTerm: perTerm.length ? total(perTerm.map((t) => ({ amount: t.spent }))) / perTerm.length : null,
  };
}

/**
 * Contribution per termijn of the saving pots that contribute in the termijn of `day`: `from` on or before its last
 * day, `until` (if any) on or after its first. Running pots move no money, so they're left out. The pots are the real
 * scenario's active ones.
 */
export function potsPerTerm(pots: PotInput[], cycle: Cycle | undefined, day: Day): number {
  const term = periodAt(cycle, day);
  return pots.filter(isSaving).reduce((sum, pot) => sum + termBudget(pot, term), 0);
}

/** Termijnen per year: the main income's cycle, else calendar months. */
export const termsPerYear = (cycle: Cycle | undefined): number => (cycle ? cyclesPerYear(cycle) : 12);

/** The saving pots among `pots`: id → `from` (YYYY-MM-DD). */
export const savingPotStarts = (pots: { id: number; kind?: PotKind; from: string }[]): Map<number, string> =>
  new Map(pots.filter(isSaving).map((pot) => [pot.id, pot.from]));

/**
 * Saving-pot purchases not yet moved back from the buffer to the current account: Σ spendings of the pots in
 * `savingPots` paid on or after the pot's `from` (earlier ones are history) − Σ buffer withdrawals. Pass only what the pot
 * itself paid (without its `overspendings` part). Running-pot
 * spendings were paid from the current account for good. Negative when more was withdrawn than spent.
 */
export function toWithdraw(
  spendings: { potId: number | null; date: string; amount: number }[],
  withdrawals: { amount: number }[],
  savingPots: ReadonlyMap<number, string>,
): number {
  const fromPot = (s: { potId: number | null; date: string }) => {
    const from = s.potId === null ? undefined : savingPots.get(s.potId);
    return from !== undefined && s.date >= from;
  };
  return total(spendings.filter(fromPot)) - total(withdrawals);
}

/**
 * Spendings that should have had a pot: no `potId` and paid (`date`, not the counting date) on or after `potsFrom`.
 * None when `potsFrom` is null. Dates YYYY-MM-DD.
 */
export function withoutPot<T extends { potId: number | null; date: string }>(spendings: T[], potsFrom: string | null): T[] {
  if (potsFrom === null) return [];
  return spendings.filter((s) => s.potId === null && s.date >= potsFrom);
}

/** Share of `term` gone by at the end of `today`: 0 before it, 1 once it's over. The schedule marker of a running pot. */
export function termShare(term: Period, today: Day): number {
  if (today < term.start) return 0;
  if (today >= term.end) return 1;
  return (today - term.start + 1) / (term.end - term.start + 1);
}

/**
 * A running pot against its schedule (the budget spread evenly over the termijn): what should be spent by `today`,
 * and the difference. Positive `difference` = spent less than the schedule.
 */
export function potSchedule(planned: number, spent: number, term: Period, today: Day): { scheduled: number; difference: number } {
  const scheduled = Math.round(planned * termShare(term, today));
  return { scheduled, difference: scheduled - spent };
}

/**
 * Pot to prefill for a spending without one: the pot of the latest earlier spending at the same counterparty (dates
 * YYYY-MM-DD), if that pot is still in `potIds`; null otherwise. A suggestion only, the user confirms it.
 */
export function suggestPot(
  target: { id: number; counterpartyId: number | null },
  spendings: { id: number; date: string; counterpartyId: number | null; potId: number | null }[],
  potIds: Set<number>,
): number | null {
  if (target.counterpartyId === null) return null;
  let best: { date: string; potId: number } | null = null;
  for (const s of spendings) {
    if (s.id === target.id || s.counterpartyId !== target.counterpartyId || s.potId === null || !potIds.has(s.potId)) continue;
    if (!best || s.date > best.date) best = { date: s.date, potId: s.potId };
  }
  return best?.potId ?? null;
}
