/** Totals over one-off spendings. Amounts are cents; negative is money back. */

export interface SpendingLine {
  amount: number;
  categoryId: number | null;
  outingId: number | null;
}

export interface Total {
  /** null = no category / no outing. */
  id: number | null;
  amount: number;
  count: number;
}

/** Sum per key, largest first; ties by id. */
export function totalsBy(lines: SpendingLine[], key: "categoryId" | "outingId"): Total[] {
  const totals = new Map<number | null, Total>();
  for (const line of lines) {
    const id = line[key];
    const total = totals.get(id) ?? { id, amount: 0, count: 0 };
    total.amount += line.amount;
    total.count += 1;
    totals.set(id, total);
  }
  return [...totals.values()].sort((a, b) => b.amount - a.amount || (a.id ?? Infinity) - (b.id ?? Infinity));
}

/** Outing id → its date (YYYY-MM-DD, null = undated), for `countingDate`. */
export type OutingDates = ReadonlyMap<number, string | null>;

export const outingDates = (outings: { id: number; date: string | null }[]): OutingDates =>
  new Map(outings.map((outing) => [outing.id, outing.date]));

/**
 * THE counting rule for every spending total, aggregate and chart: a spending of a dated outing counts on the
 * outing's (first) day, whatever day it was paid (the ticket months before, a tikkie after pay day); any other
 * spending (no outing, undated or unknown outing) on its own payment date. Plain lists may still sort by payment date.
 */
export function countingDate(line: { date: string; outingId: number | null }, outings: OutingDates): string {
  return (line.outingId === null ? null : outings.get(line.outingId)) ?? line.date;
}

/** Lines whose `countingDate` lies in `range` (inclusive, YYYY-MM-DD), in input order. */
export function inCountingRange<T extends { date: string; outingId: number | null }>(
  lines: T[],
  outings: { id: number; date: string | null }[] | OutingDates,
  range: { from: string; to: string },
): T[] {
  const dates = Array.isArray(outings) ? outingDates(outings) : outings;
  return lines.filter((line) => {
    const day = countingDate(line, dates);
    return day >= range.from && day <= range.to;
  });
}

/** Paid from a pot (buffer account): listed, but not counted in spending insights and totals. */
export const fromPot = (line: { potId?: number | null }): boolean => line.potId != null;

/**
 * Spendings in an excluded category or paid from a pot don't count in insights, charts and totals (balances keep
 * them).
 */
export function counted<T extends { categoryId: number | null; potId?: number | null }>(
  lines: T[],
  categories: { id: number; excluded: boolean }[],
): T[] {
  const excluded = new Set(
    categories
      .filter((category) => category.excluded)
      .map((category) => category.id),
  );
  return lines.filter(
    (line) => !fromPot(line) && (line.categoryId === null || !excluded.has(line.categoryId)),
  );
}

/** The pot spendings among `lines`, for "N uit potjes, tellen niet mee". */
export function potTotals(lines: { amount: number; potId?: number | null }[]): { count: number; amount: number } {
  const own = lines.filter(fromPot);
  return { count: own.length, amount: sum(own) };
}

export const sum = (lines: { amount: number }[]): number =>
  lines.reduce((total, line) => total + line.amount, 0);
