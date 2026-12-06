import { parseDay, type Day } from "./dates";
import { periodAt, shiftPeriod, type Period } from "./period";
import type { Cycle } from "./schemas";
import { sum } from "./spending";

/** One dated outing in a trend; `total` in cents. */
export interface TrendPoint {
  outingId: number;
  day: Day;
  total: number;
}

/** Outings sharing a (trimmed) name, at least two of them dated; points sorted by day. */
export interface TrendGroup {
  name: string;
  points: TrendPoint[];
}

const cents = (euros: number) => Math.round(euros * 100);

export const outingKey = (name: string): string => name.trim();

export const trendHref = (name: string): string =>
  `/uitgaven/uitjes/verloop?naam=${encodeURIComponent(outingKey(name))}`;

/** Total per outing in cents, from spendings with amounts in euros (same sum as the outings page). */
export function outingTotals(spendings: { outingId: number | null; amount: number }[]): Map<number, number> {
  const lines = new Map<number, { amount: number }[]>();
  for (const s of spendings) {
    if (s.outingId === null) continue;
    const list = lines.get(s.outingId) ?? [];
    list.push({ amount: cents(s.amount) });
    lines.set(s.outingId, list);
  }
  return new Map([...lines].map(([id, list]) => [id, sum(list)]));
}

/** Names shared by two or more dated outings, sorted by name. */
export function recurringOutings(
  outings: { id: number; name: string; date: string | null }[],
  totals: Map<number, number>,
): TrendGroup[] {
  const groups = new Map<string, TrendPoint[]>();
  for (const outing of outings) {
    if (outing.date === null) continue;
    const key = outingKey(outing.name);
    if (key === "") continue;
    const points = groups.get(key) ?? [];
    points.push({ outingId: outing.id, day: parseDay(outing.date), total: totals.get(outing.id) ?? 0 });
    groups.set(key, points);
  }
  return [...groups]
    .filter(([, points]) => points.length >= 2)
    .map(([name, points]) => ({ name, points: points.sort((a, b) => a.day - b.day || a.outingId - b.outingId) }))
    .sort((a, b) => a.name.localeCompare(b.name, "nl"));
}

export function trendStats(points: { total: number }[]): { average: number; min: number; max: number } | null {
  if (points.length === 0) return null;
  const totals = points.map((p) => p.total);
  return {
    average: Math.round(sum(points.map((p) => ({ amount: p.total }))) / points.length),
    min: Math.min(...totals),
    max: Math.max(...totals),
  };
}

/** 1, 2, 2.5 or 5 times a power of ten, at least `raw`. */
function niceStep(raw: number): number {
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * power >= raw - 1e-9) ?? 10;
  return step * power;
}

/** Round ticks covering 0 and all values, about `target` intervals; at least 0 to 100. */
export function niceTicks(values: number[], target = 5): number[] {
  const low = Math.min(0, ...values);
  const high = Math.max(low + 100, ...values);
  const step = Math.max(1, niceStep((high - low) / target));
  const ticks: number[] = [];
  for (let tick = Math.floor(low / step) * step; tick < high + step; tick += step) {
    ticks.push(tick);
    if (tick >= high && ticks.length >= 2) break;
  }
  return ticks;
}

/** Linear map from `domain` to `range`; an empty domain maps to the middle of the range. */
export function scaleLinear([d0, d1]: [number, number], [r0, r1]: [number, number]): (value: number) => number {
  if (d0 === d1) return () => (r0 + r1) / 2;
  return (value) => r0 + ((value - d0) / (d1 - d0)) * (r1 - r0);
}

/** Indices of x positions (ascending) to label, at least `minGap` apart; keeps first and, if it fits, last. */
export function labelIndices(xs: number[], minGap: number): number[] {
  if (xs.length === 0) return [];
  const last = xs.length - 1;
  const kept = [0];
  for (let i = 1; i < last; i++) {
    if (xs[i] - xs[kept.at(-1)!] >= minGap && xs[last] - xs[i] >= minGap) kept.push(i);
  }
  if (last > 0 && xs[last] - xs[0] >= minGap) kept.push(last);
  return kept;
}

/** All-time or in-range totals of one recurring name; cents. */
export interface RecurringTotal {
  name: string;
  count: number;
  total: number;
  /** Per outing, rounded to the cent. */
  average: number;
}

export interface OutingsSummary {
  /** All outings in range, recurring and one-off. */
  count: number;
  total: number;
  /** Sorted by total (highest first), then name. */
  recurring: RecurringTotal[];
  recurringTotal: number;
  /** Outings whose name isn't recurring, plus undated ones (they have no place in a trend). */
  oneOff: { count: number; total: number };
}

/**
 * Totals per recurring name (`recurring`, from `recurringOutings` over all outings) and of the one-off rest, for
 * outings dated within `range` (inclusive); without a range all outings count, undated ones too.
 */
export function outingsSummary(
  outings: { id: number; name: string; date: string | null }[],
  totals: Map<number, number>,
  recurring: TrendGroup[],
  range?: { start: Day; end: Day },
): OutingsSummary {
  const names = new Set(recurring.map((g) => g.name));
  const groups = new Map<string, { count: number; total: number }>();
  const oneOff = { count: 0, total: 0 };
  for (const outing of outings) {
    const day = outing.date === null ? null : parseDay(outing.date);
    if (range && (day === null || day < range.start || day > range.end)) continue;
    const total = totals.get(outing.id) ?? 0;
    const key = outingKey(outing.name);
    if (day !== null && names.has(key)) {
      const group = groups.get(key) ?? { count: 0, total: 0 };
      group.count += 1;
      group.total += total;
      groups.set(key, group);
    } else {
      oneOff.count += 1;
      oneOff.total += total;
    }
  }
  const rows = [...groups]
    .map(([name, { count, total }]) => ({
      name,
      count,
      total,
      average: Math.round(total / count),
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "nl"));
  const recurringTotal = rows.reduce((acc, row) => acc + row.total, 0);
  return {
    count: oneOff.count + rows.reduce((acc, row) => acc + row.count, 0),
    total: recurringTotal + oneOff.total,
    recurring: rows,
    recurringTotal,
    oneOff,
  };
}

/**
 * Up to `max` consecutive termijnen for a per-termijn chart: ending at the later of `current` and the termijn of the
 * last point, without leading termijnen that have no point. Empty when there are no points.
 */
export function chartPeriods(cycle: Cycle | undefined, groups: TrendGroup[], current: Period, max = 12): Period[] {
  const days = groups.flatMap((g) => g.points.map((p) => p.day));
  if (days.length === 0) return [];
  const lastDay = Math.max(...days);
  let period = lastDay > current.end ? periodAt(cycle, lastDay) : current;
  const periods = [period];
  while (periods.length < max) {
    period = shiftPeriod(cycle, period, -1);
    periods.unshift(period);
  }
  const first = periods.findIndex((p) => days.some((day) => day >= p.start && day <= p.end));
  return periods.slice(first === -1 ? periods.length : first);
}

/** Total per termijn (cents, 0 without an outing) for each group, aligned with `periods`. */
export function periodTotals(groups: TrendGroup[], periods: Period[]): { name: string; values: number[] }[] {
  return groups.map((group) => ({
    name: group.name,
    values: periods.map((p) =>
      group.points.filter((pt) => pt.day >= p.start && pt.day <= p.end).reduce((acc, pt) => acc + pt.total, 0),
    ),
  }));
}

/** First and last day of the `count` termijnen ending with `current`. */
export const lastPeriods = (cycle: Cycle | undefined, current: Period, count: number): Period => ({
  start: shiftPeriod(cycle, current, -(count - 1)).start,
  end: current.end,
});
