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

/** Spendings in an excluded category don't count in insights, charts and totals (balances keep them). */
export function counted<T extends { categoryId: number | null }>(
  lines: T[],
  categories: { id: number; excluded: boolean }[],
): T[] {
  const excluded = new Set(
    categories
      .filter((category) => category.excluded)
      .map((category) => category.id),
  );
  return excluded.size
    ? lines.filter(
        (line) => line.categoryId === null || !excluded.has(line.categoryId),
      )
    : lines;
}

export const sum = (lines: { amount: number }[]): number =>
  lines.reduce((total, line) => total + line.amount, 0);
