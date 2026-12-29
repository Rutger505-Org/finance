/** Most recent spendings offered to settle a debt with. */
const CANDIDATES = 30;

/**
 * Spendings that could have paid `debt` back: money out on or after its date. Those of at least its amount come first
 * (one tikkie often covers more), closest amount first; then the smaller ones, closest first.
 */
export function settleCandidates<T extends { date: string; amount: number }>(debt: { date: string; amount: number }, spendings: T[]): T[] {
  const off = (s: T) => s.amount - debt.amount;
  return spendings
    .filter((s) => s.amount > 0 && s.date >= debt.date)
    .sort((a, b) => Number(off(a) < 0) - Number(off(b) < 0) || Math.abs(off(a)) - Math.abs(off(b)) || b.date.localeCompare(a.date))
    .slice(0, CANDIDATES);
}
