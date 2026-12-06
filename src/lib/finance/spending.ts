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

/**
 * Lines for "per outing" in a range: an outing's spendings count in the range holding the outing's
 * date, whatever day they were paid (a late tikkie stays with its outing). Lines without an outing,
 * or with an undated outing, go by their own date.
 */
export function outingLinesInRange<T extends { date: string; outingId: number | null }>(
  lines: T[],
  outings: { id: number; date: string | null }[],
  range: { from: string; to: string },
): T[] {
  const outingDate = new Map(outings.map((outing) => [outing.id, outing.date]));
  return lines.filter((line) => {
    const day = (line.outingId === null ? null : outingDate.get(line.outingId)) ?? line.date;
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
