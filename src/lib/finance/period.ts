import { dayFromYMD, daysInMonth, isValidIsoDate, isoDay, parseDay, toYMD, type Day } from "./dates";
import { MAX_GAP, nextOccurrence, occurrencesBetween } from "./schedule";
import type { Cycle } from "./schemas";

/**
 * A termijn (pay period): from a payment of the main income up to and including the day before its next payment.
 * Without any income it falls back to the calendar month.
 */
export interface Period {
  /** First and last day, inclusive. */
  start: Day;
  end: Day;
}

/** The income that sets the pay period and free to spend: the one marked main, else the first. */
export const mainIncome = <T extends { main: boolean }>(incomes: T[]): T | undefined =>
  incomes.find((income) => income.main) ?? incomes[0];

function calendarMonth(day: Day): Period {
  const { year, month } = toYMD(day);
  return { start: dayFromYMD(year, month, 1), end: dayFromYMD(year, month, daysInMonth(year, month)) };
}

/** The period containing `day`; `cycle` is the main income's, undefined = calendar months. */
export function periodAt(cycle: Cycle | undefined, day: Day): Period {
  if (!cycle) return calendarMonth(day);
  // Last payment on or before `day`: every cycle has one within MAX_GAP days.
  const start = occurrencesBetween(cycle, day - MAX_GAP - 1, day).at(-1);
  if (start === undefined) throw new Error("Cycle has no previous occurrence");
  return { start, end: nextOccurrence(cycle, start) - 1 };
}

/** The period `delta` periods before (negative) or after (positive) `period`. */
export function shiftPeriod(cycle: Cycle | undefined, period: Period, delta: number): Period {
  let result = period;
  for (let i = 0; i < Math.abs(delta); i++) {
    result = periodAt(cycle, delta > 0 ? result.end + 1 : result.start - 1);
  }
  return result;
}

export const periodLength = (period: Period): number => period.end - period.start + 1;

/**
 * The period picked by a `?termijn=YYYY-MM-DD` search param (any day in it, normally its start) and the current one;
 * a missing or invalid value picks the current period.
 */
export function selectedPeriod(
  cycle: Cycle | undefined,
  param: string | string[] | undefined,
  today: Day,
): { period: Period; current: Period } {
  const current = periodAt(cycle, today);
  const period = typeof param === "string" && isValidIsoDate(param) ? periodAt(cycle, parseDay(param)) : current;
  return { period, current };
}

/** Search param of the termijn: any day in it, normally its first; left out for the current one. */
export const TERMIJN_PARAM = "termijn";

/** Link to `path` for `period`: the bare path for the current one, else `?termijn=<start>`. */
export function periodHref(path: string, period: Period, current: Period): string {
  return period.start === current.start ? path : `${path}?${TERMIJN_PARAM}=${isoDay(period.start)}`;
}

/** First and last day as YYYY-MM-DD, for the repository's `from`/`to` filters. */
export const periodRange = (period: Period): { from: string; to: string } => ({
  from: isoDay(period.start),
  to: isoDay(period.end),
});
