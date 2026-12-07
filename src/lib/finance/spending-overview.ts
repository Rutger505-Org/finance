import { outingKey } from "./outing-trend";
import { counted, inCountingRange, potTotals, sum, totalsBy, type SpendingLine, type Total } from "./spending";

/** One recurring outing name in a termijn; cents. */
export interface RecurringBucket {
  name: string;
  amount: number;
  /** Spendings in this bucket. */
  count: number;
  /** Distinct outings with a spending in this bucket. */
  outings: number;
}

/**
 * Spendings of one termijn split two ways (cents): every spending per category (adds up to `total`), and the outing
 * spendings per recurring outing name plus all other outings together (adds up to `outingTotal`).
 */
export interface SpendingOverview {
  total: number;
  /** All spendings, outing ones included, per category (id null = no category), largest first. */
  categories: Total[];
  /** Spent on outings: `recurring` plus `otherOutings`. */
  outingTotal: number;
  /** Largest first, then name. */
  recurring: RecurringBucket[];
  /** Outings whose name isn't recurring, undated ones and unknown ids. */
  otherOutings: { amount: number; count: number; outings: number };
}

/**
 * Buckets for `lines` (already filtered to the termijn and to counted categories). An outing counts as recurring
 * when it is dated and its trimmed name is in `recurringNames` (`recurringNames`).
 */
export function spendingOverview(
  lines: SpendingLine[],
  outings: { id: number; name: string; date: string | null }[],
  recurringNames: Set<string>,
): SpendingOverview {
  const byId = new Map(outings.map((outing) => [outing.id, outing]));
  const recurring = new Map<string, { amount: number; count: number; ids: Set<number> }>();
  const other = { amount: 0, count: 0, ids: new Set<number>() };

  for (const line of lines) {
    if (line.outingId === null) continue;
    const outing = byId.get(line.outingId);
    const key = outing?.date != null ? outingKey(outing.name) : null;
    let bucket = other;
    if (key !== null && recurringNames.has(key)) {
      bucket = recurring.get(key) ?? { amount: 0, count: 0, ids: new Set<number>() };
      recurring.set(key, bucket);
    }
    bucket.amount += line.amount;
    bucket.count += 1;
    bucket.ids.add(line.outingId);
  }

  return {
    total: sum(lines),
    categories: totalsBy(lines, "categoryId"),
    outingTotal: sum(lines.filter((line) => line.outingId !== null)),
    recurring: [...recurring]
      .map(([name, { amount, count, ids }]) => ({
        name,
        amount,
        count,
        outings: ids.size,
      }))
      .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, "nl")),
    otherOutings: {
      amount: other.amount,
      count: other.count,
      outings: other.ids.size,
    },
  };
}

/** A termijn's spendings by the counting rule, bucketed like `spendingOverview`; amounts of `lines` and up in cents. */
export interface TermijnSpendings<T> {
  /** Spendings (euros, as given) whose counting date lies in the termijn, excluded categories included: for lists. */
  spendings: T[];
  /** The counted ones (no excluded category, not from a pot), in cents. */
  lines: (T & SpendingLine)[];
  /** What the excluded categories left out (a pot spending in one only counts under `fromPots`). */
  excluded: { count: number; amount: number };
  /** What the pot spendings left out. */
  fromPots: { count: number; amount: number };
  overview: SpendingOverview;
}

/**
 * Everything Uitgaven shows for one termijn (`range`, inclusive YYYY-MM-DD) from all spendings (euros): the counting
 * rule (`inCountingRange`), excluded categories and pot spendings out (`counted`), then the buckets. `names` = the recurring names.
 */
export function termijnSpendings<
  T extends { date: string; amount: number; outingId: number | null; categoryId: number | null; potId?: number | null },
>(
  all: T[],
  lookups: { outings: { id: number; name: string; date: string | null }[]; categories: { id: number; excluded: boolean }[] },
  range: { from: string; to: string },
  names: Set<string>,
): TermijnSpendings<T> {
  const spendings = inCountingRange(all, lookups.outings, range);
  const inCents = spendings.map((s) => ({ ...s, amount: Math.round(s.amount * 100) }));
  const lines = counted(inCents, lookups.categories);
  const fromPots = potTotals(inCents);
  return {
    spendings,
    lines,
    excluded: {
      count: inCents.length - lines.length - fromPots.count,
      amount: sum(inCents) - sum(lines) - fromPots.amount,
    },
    fromPots,
    overview: spendingOverview(lines, lookups.outings, names),
  };
}
