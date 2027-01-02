import type { Day } from "./dates";
import { periodAt, shiftPeriod, type Period } from "./period";
import type { Cycle } from "./schemas";

/**
 * Trends and estimates: like with like. The chosen termijn so far against earlier termijnen up to the same day of the
 * termijn, the week so far against earlier calendar weeks up to the same weekday, and a pot's suggested amount from its
 * complete termijnen. Spendings come in already filtered (counting rule, paid by today); `since` is the first day with
 * data (a pot's `from` or its first spending), so periods before it don't pull the average down. All amounts cents.
 */

export interface TrendSpending {
  /** Counting day (`countingDate`); in a pot's own trend its payment date. */
  day: Day;
  amount: number;
}

export interface PeriodTotal extends Period {
  spent: number;
}

export interface Comparison {
  /** The termijn or week compared. */
  period: Period;
  /** Last day counted: `asOf` cut to the period. */
  through: Day;
  /** Spent in `period` through `through`. */
  soFar: number;
  /** The earlier periods (oldest first, in full), at most the asked number, none before `since`. */
  earlier: PeriodTotal[];
  /** Earlier periods on average up to the same point (same day of the termijn, same weekday); null without any. */
  average: number | null;
  /** soFar − average: positive = spent more than before; null without earlier periods. */
  difference: number | null;
}

export interface Trend {
  term: Comparison;
  week: Comparison;
}

export const TREND_TERMS = 6;
export const TREND_WEEKS = 8;

const spentIn = (spendings: TrendSpending[], start: Day, end: Day): number =>
  spendings.reduce((total, s) => (s.day >= start && s.day <= end ? total + s.amount : total), 0);

const mondayOf = (day: Day): Day => day - ((((day + 3) % 7) + 7) % 7);

function compare(spendings: TrendSpending[], period: Period, earlierPeriods: Period[], asOf: Day): Comparison {
  const through = Math.max(period.start, Math.min(asOf, period.end));
  const offset = through - period.start;
  const complete = through === period.end;
  const soFar = spentIn(spendings, period.start, through);
  const earlier = earlierPeriods.map((p) => ({ ...p, spent: spentIn(spendings, p.start, p.end) }));
  // A finished period compares whole periods (termijnen differ in length); one under way the same stretch of each.
  const atSamePoint = earlierPeriods.map((p) =>
    complete ? spentIn(spendings, p.start, p.end) : spentIn(spendings, p.start, Math.min(p.start + offset, p.end)),
  );
  const average = atSamePoint.length ? atSamePoint.reduce((a, b) => a + b, 0) / atSamePoint.length : null;
  return { period, through, soFar, earlier, average, difference: average === null ? null : soFar - average };
}

/** Up to `count` termijnen before `term`, oldest first, none ending before `since`. */
export function earlierTerms(cycle: Cycle | undefined, term: Period, since: Day, count: number): Period[] {
  const terms: Period[] = [];
  for (let p = shiftPeriod(cycle, term, -1); terms.length < count && p.start >= periodAt(cycle, since).start; p = shiftPeriod(cycle, p, -1)) {
    terms.unshift(p);
  }
  return terms;
}

/**
 * `term` through `asOf` (today, or its end when it's over) against up to `terms` termijnen before it, and the calendar
 * week (Monday–Sunday) of that day against up to `weeks` weeks before it.
 */
export function trend(
  spendings: TrendSpending[],
  cycle: Cycle | undefined,
  term: Period,
  asOf: Day,
  since: Day,
  terms = TREND_TERMS,
  weeks = TREND_WEEKS,
): Trend {
  const day = Math.max(term.start, Math.min(asOf, term.end));
  const monday = mondayOf(day);
  const earlierWeeks: Period[] = [];
  for (let start = monday - 7; earlierWeeks.length < weeks && start >= mondayOf(since); start -= 7) {
    earlierWeeks.unshift({ start, end: start + 6 });
  }
  return {
    term: compare(spendings, term, earlierTerms(cycle, term, since, terms), asOf),
    week: compare(spendings, { start: monday, end: monday + 6 }, earlierWeeks, day),
  };
}

export interface PotEstimate {
  /** The complete termijnen it is based on, oldest first, with what was spent in each. */
  basis: PeriodTotal[];
  /** Spent per termijn on average over `basis`, unrounded. */
  average: number;
  /** The average rounded up to whole euros: the suggested amount per termijn. */
  suggested: number;
  /** The average per calendar week (×7 ÷ average termijn length), rounded. */
  perWeek: number;
  /** Where a change takes effect without touching earlier numbers: the first day of the next termijn. */
  from: Day;
}

/** The suggestion follows the last two complete termijnen, for every pot kind: recent and easy to check by hand. */
export const ESTIMATE_TERMS = 2;

/**
 * Suggested amount per termijn: the average of the last `count` complete termijnen (before the one of `today`, none
 * before `since`), rounded up to whole euros; null without any. A suggestion only: applying it is a new amount
 * timeline entry from `from`.
 */
export function potEstimate(
  spendings: TrendSpending[],
  cycle: Cycle | undefined,
  today: Day,
  since: Day,
  count = ESTIMATE_TERMS,
): PotEstimate | null {
  const current = periodAt(cycle, today);
  const terms = earlierTerms(cycle, current, since, count);
  if (terms.length === 0) return null;
  const basis = terms.map((t) => ({ ...t, spent: spentIn(spendings, t.start, t.end) }));
  const average = basis.reduce((total, t) => total + t.spent, 0) / basis.length;
  const days = terms.reduce((total, t) => total + t.end - t.start + 1, 0) / terms.length;
  return {
    basis,
    average,
    suggested: Math.max(0, Math.ceil(average / 100) * 100),
    perWeek: Math.round((average * 7) / days),
    from: current.end + 1,
  };
}
