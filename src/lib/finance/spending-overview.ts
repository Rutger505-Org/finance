import { outingKey } from "./outing-trend";
import { counted, inCountingRange, potTotals, sum, totalsBy, type SpendingLine, type Total } from "./spending";

/** One outing (by id, so same-named outings on different dates stay apart) in a termijn; cents. */
export interface OutingBucket {
  id: number;
  /** Trimmed name; `#<id>` when the id is unknown. */
  name: string;
  date: string | null;
  /** False for an id that isn't in `outings` (deleted outing). */
  known: boolean;
  /** Another bucket of this termijn has the same name: label it with its date to tell them apart. */
  sharedName: boolean;
  amount: number;
  /** Spendings in this bucket. */
  count: number;
}

/**
 * Spendings of one termijn split two ways (cents): every spending per category (adds up to `total`), and the outing
 * spendings per outing (adds up to `outingTotal`).
 */
export interface SpendingOverview {
  total: number;
  /** All spendings, outing ones included, per category (id null = no category), largest first. */
  categories: Total[];
  /** Spent on outings: the sum of `outings`. */
  outingTotal: number;
  /** Every outing with a spending, one each, largest first, then name, date, id. */
  outings: OutingBucket[];
}

/** Buckets for `lines` (already filtered to the termijn and to counted categories). */
export function spendingOverview(
  lines: SpendingLine[],
  outings: { id: number; name: string; date: string | null }[],
): SpendingOverview {
  const byId = new Map(outings.map((outing) => [outing.id, outing]));
  const buckets = new Map<number, OutingBucket>();

  for (const line of lines) {
    if (line.outingId === null) continue;
    let bucket = buckets.get(line.outingId);
    if (bucket === undefined) {
      const outing = byId.get(line.outingId);
      bucket = {
        id: line.outingId,
        name: outing ? outingKey(outing.name) : `#${line.outingId}`,
        date: outing?.date ?? null,
        known: outing !== undefined,
        sharedName: false,
        amount: 0,
        count: 0,
      };
      buckets.set(line.outingId, bucket);
    }
    bucket.amount += line.amount;
    bucket.count += 1;
  }

  const perName = new Map<string, number>();
  for (const bucket of buckets.values()) perName.set(bucket.name, (perName.get(bucket.name) ?? 0) + 1);

  return {
    total: sum(lines),
    categories: totalsBy(lines, "categoryId"),
    outingTotal: sum(lines.filter((line) => line.outingId !== null)),
    outings: [...buckets.values()]
      .map((bucket) => ({ ...bucket, sharedName: perName.get(bucket.name)! > 1 }))
      .sort(
        (a, b) =>
          b.amount - a.amount ||
          a.name.localeCompare(b.name, "nl") ||
          (a.date ?? "").localeCompare(b.date ?? "") ||
          a.id - b.id,
      ),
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
 * rule (`inCountingRange`), excluded categories and pot spendings out (`counted`), then the buckets.
 */
export function termijnSpendings<
  T extends { date: string; amount: number; outingId: number | null; categoryId: number | null; potId?: number | null },
>(
  all: T[],
  lookups: { outings: { id: number; name: string; date: string | null }[]; categories: { id: number; excluded: boolean }[] },
  range: { from: string; to: string },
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
    overview: spendingOverview(lines, lookups.outings),
  };
}
