import type { Day } from "./dates";
import { periodAt } from "./period";
import { occurrenceKey, type PlanLine } from "./balances";
import { outflows, type PlanInput } from "./plan";
import { withinBounds } from "./schedule";
import { isSaving, potTerm, type PotInput, type PotSpending } from "./pots";
import type { Cycle } from "./schemas";

/**
 * "Over" (`Overview.current.leftover`): money on the current account without a destination, to move to the savings
 * account chosen in the settings. Free to spend minus what the running pots still hold for the rest of the termijn and what the buffer
 * account still misses. It may stay there all termijn, spendings without a pot come off it; only what an earlier termijn
 * left goes to savings (`leftoverToSave`).
 * When a termijn ends its running pots stop holding money, so their leftovers land in "Over" too. All amounts cents.
 */

export interface PotReserve {
  potId: number;
  /** Budget of the current termijn − its spendings already off the balance; never below 0. */
  amount: number;
}

/**
 * What each running pot still holds of the termijn of `today`. `spendings` are only those already reflected in the
 * current account's balance (paid by the checkpoint): later ones haven't left the account yet, so their money stays
 * held. Overspent pots hold nothing (that money is already gone) and are left out.
 */
export function runningReserves(
  pots: (PotInput & { id: number })[],
  spendings: PotSpending[],
  cycle: Cycle | undefined,
  today: Day,
): PotReserve[] {
  const term = periodAt(cycle, today);
  return pots
    .filter((pot) => !isSaving(pot))
    .map((pot) => ({ potId: pot.id, amount: Math.max(0, potTerm(pot, spendings, cycle, today, term).balance) }))
    .filter((reserve) => reserve.amount > 0);
}

/** Income booked on or before the balance's day while its planned day is later (paid early, e.g. before a weekend). */
export interface EarlyIncome {
  incomeId: number;
  name: string;
  /** Planned day. */
  day: Day;
  amount: number;
}

export function earlyIncomes(lines: PlanLine[], day: Day): EarlyIncome[] {
  const early = new Map<string, EarlyIncome>();
  for (const { link, day: paid, name, amount } of lines) {
    if (link.kind !== "income" || link.day <= day || paid > day) continue;
    const key = `${link.incomeId}:${link.day}`;
    early.set(key, { incomeId: link.incomeId, name, day: link.day, amount: (early.get(key)?.amount ?? 0) + amount });
  }
  return [...early.values()];
}

/**
 * The part of the leftover that isn't this termijn's own and so goes to savings. This termijn's own part is what the plan
 * leaves (`toDivide`) plus extra money in (one-off incomes, taken from savings) minus spendings without a pot, all up to
 * the balance; it stays available until the termijn ends.
 */
export function leftoverToSave(leftover: number, term: { toDivide: number; extra: number; withoutPot: number }): number {
  return Math.max(0, leftover - Math.max(0, term.toDivide + term.extra - term.withoutPot));
}

/** An expense whose money is back on the current account while its payment hasn't left yet. */
export interface ToPay {
  expenseId?: number;
  name: string;
  /** Due day. */
  day: Day;
  amount: number;
}

/** Money someone advanced that hasn't left the current account's balance yet. */
export interface Owed {
  debtId: number;
  name: string;
  /** When it was spent. */
  day: Day;
  amount: number;
}

/** A refund this long ago without a payment is no longer expected to be paid. */
const UNPAID_DAYS = 14;
/** How far ahead a refund can be booked before its planned day. */
const EARLY_DAYS = 14;

/**
 * Refunds (fixed → current) in the current account's balance at a checkpoint whose expense isn't paid yet: that money
 * isn't free. Booked lines win over the plan: a refund booked without a payment line is unpaid, also after its due day.
 * Without lines the refund came in on its planned day and the payment left on the due day; on a checkpoint with a time
 * on that day it is taken as still to come.
 */
export function refundedToPay(input: PlanInput, lines: PlanLine[], checkpoint: { day: Day; time: string | null }): ToPay[] {
  const { day, time } = checkpoint;
  const booked = new Map<string, PlanLine[]>();
  for (const line of lines) {
    const key = occurrenceKey(line.link);
    if (key !== null) booked.set(key, [...(booked.get(key) ?? []), line]);
  }
  const total = (items: PlanLine[]) =>
    items.filter((line) => line.day <= day).reduce((sum, line) => sum + line.amount, 0);
  return input.expenses
    .filter((expense) => expense.account === "current")
    .flatMap((expense) =>
      outflows(expense, day - UNPAID_DAYS - 1, day + EARLY_DAYS).flatMap(({ day: refundDay, amount }): ToPay[] => {
        const due = refundDay + 1;
        if (!withinBounds(due, expense)) return [];
        const linesOf = (kind: "refund" | "expense", on: Day) =>
          expense.id === undefined ? [] : (booked.get(`${kind}:${expense.id}:${on}`) ?? []);
        const refunds = linesOf("refund", refundDay);
        const payments = linesOf("expense", due);
        const received = refunds.length > 0 ? total(refunds) : refundDay <= day ? amount : 0;
        const paid =
          payments.length > 0
            ? total(payments) < 0
            : refunds.length === 0 && (time === null ? due <= day : due < day);
        return received > 0 && !paid ? [{ expenseId: expense.id, name: expense.name, day: due, amount: received }] : [];
      }),
    );
}
