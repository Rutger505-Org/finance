import { parseDay, type Day } from "./dates";

/**
 * Amount timeline: an item's amount changes from a date, never retroactively. The first entry has `from` null
 * (valid from the beginning), later entries have strictly increasing days. Only the amount varies; cycle, account
 * and bounds stay single values on the item. Unit is the caller's (cents in the plan, euros in the API).
 */
export interface AmountEntry {
  from: Day | null;
  amount: number;
}

export type Amounts = AmountEntry[];

export const constantAmount = (amount: number): Amounts => [{ from: null, amount }];

/** The amount valid on `day`: the last entry starting on or before it. */
export function amountAt(amounts: Amounts, day: Day): number {
  let amount = amounts[0]?.amount ?? 0;
  for (const entry of amounts) {
    if (entry.from === null || entry.from <= day) amount = entry.amount;
    else break;
  }
  return amount;
}

/** The highest amount valid on any day from `day` through `until` (null = no end): what to save up for. */
export function highestFrom(amounts: Amounts, day: Day, until?: Day | null): number {
  let highest = amountAt(amounts, day);
  for (const entry of amounts) {
    if (entry.from === null || entry.from <= day) continue;
    if (until != null && entry.from > until) break;
    highest = Math.max(highest, entry.amount);
  }
  return highest;
}

/**
 * The timeline with `amount` from `from` on: an entry on that exact day is replaced, later entries stay. A change
 * that doesn't change the amount adds nothing.
 */
export function changeFrom(amounts: Amounts, from: Day, amount: number): Amounts {
  if (amounts.length === 0) return constantAmount(amount);
  const kept = amounts.filter((entry) => entry.from !== from);
  const index = kept.findIndex((entry) => entry.from !== null && entry.from > from);
  const entry = { from, amount };
  return compactAmounts(index === -1 ? [...kept, entry] : [...kept.slice(0, index), entry, ...kept.slice(index)]);
}

/** Drops entries that repeat the amount before them; a timeline that never changes becomes one entry. */
export function compactAmounts(amounts: Amounts): Amounts {
  return amounts.filter((entry, index) => index === 0 || entry.amount !== amounts[index - 1].amount);
}

export const mapAmounts = (amounts: Amounts, f: (amount: number) => number): Amounts =>
  amounts.map((entry) => ({ from: entry.from, amount: f(entry.amount) }));

/** A timeline with ISO `from` dates (API, forms) as days. */
export const parseAmounts = (amounts: { from: string | null; amount: number }[]): Amounts =>
  amounts.map((entry) => ({ from: entry.from === null ? null : parseDay(entry.from), amount: entry.amount }));
