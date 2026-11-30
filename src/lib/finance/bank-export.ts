import type { Day } from "./dates";

/**
 * Period to pick on the bank's download page: from the last day with a booked line (inclusive, it may have been
 * exported halfway through that day; booked lines are recognised again) through yesterday (today isn't complete
 * yet). Last booked day is today or later: just that day. Nothing booked yet: null.
 */
export function bankExportPeriod(lastBooked: Day | null, today: Day): { from: Day; to: Day } | null {
  if (lastBooked === null) return null;
  return { from: lastBooked, to: Math.max(lastBooked, today - 1) };
}
