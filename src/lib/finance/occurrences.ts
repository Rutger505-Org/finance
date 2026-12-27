import { amountAt, type Amounts } from "./amounts";
import type { Day } from "./dates";
import { nextOccurrenceWithin, type Bounds } from "./schedule";
import type { Cycle } from "./schemas";

/** An income, expense or fixed transfer: when it happens and how much each time. */
export interface RecurringItem extends Bounds {
  amounts: Amounts;
  cycle: Cycle;
}

export interface Occurrence {
  day: Day;
  /** The amount valid on `day`. */
  amount: number;
}

/** The next `count` occurrences from `today` (inclusive) within the item's bounds, each at the amount on its day. */
export function upcomingOccurrences(item: RecurringItem, today: Day, count: number): Occurrence[] {
  const result: Occurrence[] = [];
  let after = today - 1;
  while (result.length < count) {
    const day = nextOccurrenceWithin(item.cycle, after, item);
    if (day === null) break;
    result.push({ day, amount: amountAt(item.amounts, day) });
    after = day;
  }
  return result;
}

/** The next `count` occurrences over all `items` together, earliest first (same day: in the order given). */
export function nextOccurrences<T>(items: { item: T; recurring: RecurringItem }[], today: Day, count: number): (Occurrence & { item: T })[] {
  return items
    .flatMap(({ item, recurring }) => upcomingOccurrences(recurring, today, count).map((occurrence) => ({ ...occurrence, item })))
    .sort((a, b) => a.day - b.day)
    .slice(0, count);
}

/**
 * The bank description in a booked line's key (account|date|balance before|balance after|description); the key itself
 * when it has another shape. The description may contain "|" itself.
 */
export function bookedLineDescription(key: string): string {
  const parts = key.split("|");
  return parts.length < 5 ? key : parts.slice(4).join("|").trim() || key;
}
