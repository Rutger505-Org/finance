import { outingRange, rangeLength } from "./outing-calendar";
import { isTrip } from "./outing-trend";
import type { Day } from "./dates";

/** Net amount (cents) of one category within a trip; `categoryId` null = no category. */
export interface TripCategory {
  categoryId: number | null;
  total: number;
}

/** A multi-day outing with its net cost (cents) over all its spendings, whatever day they were paid. */
export interface Trip {
  outingId: number;
  name: string;
  start: Day;
  /** Inclusive last day. */
  end: Day;
  /** Days inclusive, at least 2. */
  days: number;
  total: number;
  /** `total / days`, rounded to whole cents. */
  perDay: number;
  /** Per category, highest total first (then by id, no category last). */
  categories: TripCategory[];
}

const cents = (euros: number) => Math.round(euros * 100);

/**
 * Every trip (`isTrip`, dated), newest first (start, then id, descending), not limited to any termijn; a trip without
 * spendings has total 0 and no categories. Pass `counted` spendings (euros) so excluded categories and pots stay out,
 * like the outing charts next to it.
 */
export function outingTrips(
  spendings: { amount: number; outingId: number | null; categoryId: number | null }[],
  outings: { id: number; name: string; date: string | null; endDate: string | null }[],
): Trip[] {
  const perTrip = new Map<number, Map<number | null, number>>();
  for (const outing of outings) if (isTrip(outing) && outing.date !== null) perTrip.set(outing.id, new Map());
  for (const s of spendings) {
    const categories = s.outingId === null ? undefined : perTrip.get(s.outingId);
    if (!categories) continue;
    categories.set(s.categoryId, (categories.get(s.categoryId) ?? 0) + cents(s.amount));
  }
  return outings
    .flatMap((outing) => {
      const categories = perTrip.get(outing.id);
      const range = outingRange(outing);
      if (!categories || !range) return [];
      const days = rangeLength(range);
      const total = [...categories.values()].reduce((acc, amount) => acc + amount, 0);
      return [
        {
          outingId: outing.id,
          name: outing.name,
          start: range.start,
          end: range.end,
          days,
          total,
          perDay: Math.round(total / days),
          categories: [...categories]
            .map(([categoryId, amount]) => ({ categoryId, total: amount }))
            .sort(
              (a, b) =>
                b.total - a.total ||
                (a.categoryId ?? Number.MAX_SAFE_INTEGER) - (b.categoryId ?? Number.MAX_SAFE_INTEGER),
            ),
        },
      ];
    })
    .sort((a, b) => b.start - a.start || b.outingId - a.outingId);
}
