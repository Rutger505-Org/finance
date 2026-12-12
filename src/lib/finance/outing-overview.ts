import { outingKinds, type OutingKind } from "./outing-trend";
import { periodRange, shiftPeriod, type Period } from "./period";
import type { Cycle } from "./schemas";
import { termijnSpendings, type OutingBucket } from "./spending-overview";

/** An outing of one termijn (`OutingBucket`, cents) with how it counts. */
export interface KindedBucket extends OutingBucket {
  kind: OutingKind;
}

/** Order of the kinds on Uitgaven: recurring, one-off, trips. */
export const OUTING_KINDS: readonly OutingKind[] = ["recurring", "oneOff", "trip"];

/** Difference (cents) between two amounts: up = spent more, down = less. */
export interface Change {
  diff: number;
  direction: "up" | "down" | "same";
}

/** `now - before`; null when either side has no data. */
export function change(now: number | null, before: number | null): Change | null {
  if (now === null || before === null) return null;
  const diff = now - before;
  return { diff, direction: diff > 0 ? "up" : diff < 0 ? "down" : "same" };
}

/**
 * The outings of `count` termijnen, the selected one first, then each one before it: per termijn the same buckets as the
 * Uitgaven pie (`termijnSpendings`: counting rule, so a dated outing and a trip count in the termijn of their (start)
 * date; excluded categories and pots out), each with its kind (`outingKinds`). Pass all spendings in euros.
 */
export function outingTermijnen<
  T extends { date: string; amount: number; outingId: number | null; categoryId: number | null; potId?: number | null },
>(
  spendings: T[],
  lookups: {
    outings: { id: number; name: string; date: string | null; endDate?: string | null }[];
    categories: { id: number; excluded: boolean }[];
  },
  cycle: Cycle | undefined,
  period: Period,
  count: number,
): KindedBucket[][] {
  const kindOf = outingKinds(lookups.outings);
  const result: KindedBucket[][] = [];
  for (let i = 0; i < count; i++) {
    const termijn = shiftPeriod(cycle, period, -i);
    const { overview } = termijnSpendings(spendings, lookups, periodRange(termijn));
    result.push(overview.outings.map((bucket) => ({ ...bucket, kind: kindOf(bucket.id) })));
  }
  return result;
}

/** One kind's total in a termijn (cents) and its change against the termijn before. */
export interface KindTotal {
  kind: OutingKind;
  total: number;
  /** Outings of this kind in the termijn. */
  count: number;
  /** Null when the termijn before had no outing of this kind. */
  change: Change | null;
}

const total = (buckets: KindedBucket[]): number => buckets.reduce((acc, bucket) => acc + bucket.amount, 0);

/** Per kind (`OUTING_KINDS` order) the total of `current` and its change against `previous` (the termijn before). */
export function outingKindTotals(current: KindedBucket[], previous: KindedBucket[]): KindTotal[] {
  return OUTING_KINDS.map((kind) => {
    const now = current.filter((bucket) => bucket.kind === kind);
    const before = previous.filter((bucket) => bucket.kind === kind);
    return {
      kind,
      total: total(now),
      count: now.length,
      change: before.length === 0 ? null : change(total(now), total(before)),
    };
  });
}

/** A recurring outing name in the recurring table; cents. */
export interface RecurringRow {
  name: string;
  /** Nights in the selected termijn. */
  nights: number;
  /** Per night in the selected termijn; null without a night. */
  average: number | null;
  /** Per night over the termijnen before, all nights weighted equally; null without a night. */
  previousAverage: number | null;
  /** `average` against `previousAverage`: going more often isn't more expensive, a pricier night is. */
  change: Change | null;
}

/**
 * One row per recurring name with a night in any of `termijnen` (`outingTermijnen`: selected first, then the ones
 * before): its nights and average per night in the selected one against the average per night of the others
 * combined. Most nights first, then by name.
 */
export function recurringRows(termijnen: KindedBucket[][]): RecurringRow[] {
  const [selected = [], ...before] = termijnen;
  const stats = new Map<string, { nights: number; total: number; previousNights: number; previousTotal: number }>();
  const entry = (name: string) => {
    let stat = stats.get(name);
    if (!stat) {
      stat = { nights: 0, total: 0, previousNights: 0, previousTotal: 0 };
      stats.set(name, stat);
    }
    return stat;
  };
  for (const bucket of selected) {
    if (bucket.kind !== "recurring") continue;
    const stat = entry(bucket.name);
    stat.nights += 1;
    stat.total += bucket.amount;
  }
  for (const bucket of before.flat()) {
    if (bucket.kind !== "recurring") continue;
    const stat = entry(bucket.name);
    stat.previousNights += 1;
    stat.previousTotal += bucket.amount;
  }
  return [...stats]
    .map(([name, stat]) => {
      const average = stat.nights === 0 ? null : Math.round(stat.total / stat.nights);
      const previousAverage = stat.previousNights === 0 ? null : Math.round(stat.previousTotal / stat.previousNights);
      return { name, nights: stat.nights, average, previousAverage, change: change(average, previousAverage) };
    })
    .sort((a, b) => b.nights - a.nights || a.name.localeCompare(b.name, "nl"));
}

/** The one-off outings and trips of a termijn, highest total first (then name, date, id). */
export const looseOutings = (buckets: KindedBucket[]): KindedBucket[] =>
  buckets
    .filter((bucket) => bucket.kind !== "recurring")
    .sort(
      (a, b) =>
        b.amount - a.amount ||
        a.name.localeCompare(b.name, "nl") ||
        (a.date ?? "").localeCompare(b.date ?? "") ||
        a.id - b.id,
    );
