import { parseDay, type Day } from "./dates";
import { shiftPeriod, type Period } from "./period";
import type { Cycle } from "./schemas";
import { countingDate, outingDates, sum } from "./spending";

/** One dated outing in a trend; `total` in cents. */
export interface TrendPoint {
  outingId: number;
  day: Day;
  total: number;
}

/** Named amounts on days (cents), for a per-termijn chart (`chartPeriods`, `periodTotals`). */
export interface PeriodGroup {
  name: string;
  points: { day: Day; total: number }[];
}

/** Outings sharing a (trimmed) name, at least two of them dated; points sorted by day. */
export interface TrendGroup extends PeriodGroup {
  points: TrendPoint[];
}

const cents = (euros: number) => Math.round(euros * 100);

export const outingKey = (name: string): string => name.trim();

/** Name of the chart group with every non-recurring outing (`outingSpendingGroups`). */
export const OTHER_OUTINGS = "Overige uitjes";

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

/** The recurring names (see `recurringOutings`); totals don't matter for which names recur. */
export const recurringNames = (outings: { id: number; name: string; date: string | null }[]): Set<string> =>
  new Set(recurringOutings(outings, new Map()).map((group) => group.name));

/**
 * Outing spendings (euros) as per-termijn chart groups by the counting rule (`countingDate`): one group per recurring
 * name (dated outing, name in `names`), then every other outing together as `other` (left out when empty); pass
 * counted spendings so excluded categories stay out. Amounts in cents.
 */
export function outingSpendingGroups(
  spendings: { date: string; amount: number; outingId: number | null }[],
  outings: { id: number; name: string; date: string | null }[],
  names: Set<string>,
  other: string,
): PeriodGroup[] {
  const byId = new Map(outings.map((outing) => [outing.id, outing]));
  const dates = outingDates(outings);
  const groups = new Map<string, PeriodGroup["points"]>([...names].sort((a, b) => a.localeCompare(b, "nl")).map((name) => [name, []]));
  const rest: PeriodGroup["points"] = [];
  for (const s of spendings) {
    if (s.outingId === null) continue;
    const outing = byId.get(s.outingId);
    const key = outing?.date != null ? outingKey(outing.name) : null;
    const points = (key === null ? undefined : groups.get(key)) ?? rest;
    points.push({ day: parseDay(countingDate(s, dates)), total: cents(s.amount) });
  }
  return [
    ...[...groups].filter(([, points]) => points.length > 0).map(([name, points]) => ({ name, points })),
    ...(rest.length > 0 ? [{ name: other, points: rest }] : []),
  ];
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

/** How many termijnen the per-termijn charts show (`chartPeriods`). */
export const CHART_TERMS = 3;

/**
 * Up to `max` consecutive termijnen for a per-termijn chart, ending at `current` (never a future one, also when a
 * point lies after it, e.g. tickets for an outing next year), without leading termijnen that have no point. Empty when
 * no point lies in that range.
 */
export function chartPeriods(
  cycle: Cycle | undefined,
  groups: PeriodGroup[],
  current: Period,
  max = CHART_TERMS,
): Period[] {
  const periods = [current];
  while (periods.length < max) periods.unshift(shiftPeriod(cycle, periods[0], -1));
  const days = groups.flatMap((g) => g.points.map((p) => p.day));
  const first = periods.findIndex((p) => days.some((day) => day >= p.start && day <= p.end));
  return first === -1 ? [] : periods.slice(first);
}

/** Total per termijn (cents, 0 without an outing) for each group, aligned with `periods`. */
export function periodTotals(groups: PeriodGroup[], periods: Period[]): { name: string; values: number[] }[] {
  return groups.map((group) => ({
    name: group.name,
    values: periods.map((p) =>
      group.points.filter((pt) => pt.day >= p.start && pt.day <= p.end).reduce((acc, pt) => acc + pt.total, 0),
    ),
  }));
}
