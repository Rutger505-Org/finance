import { outingLabel } from "../format";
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

/** Name of the chart series with every non-recurring outing (`outingNights`). */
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

/** One outing occurrence (a night) on the per-outing chart; `total` in cents. */
export interface OutingNight {
  outingId: number;
  day: Day;
  total: number;
  /** `outingLabel`: the name, with its date when another night shown has the same name (like the pies). */
  label: string;
}

/** A recurring name, or `OTHER_OUTINGS`, with its nights sorted by day. */
export interface OutingNightSeries {
  name: string;
  nights: OutingNight[];
}

/** A multi-day outing (a trip): it has an end date (stored null when equal to the date). */
export const isTrip = (outing: { endDate?: string | null }): boolean => outing.endDate != null;

/**
 * Every single-day outing with its own total (cents) on its own day, for the last `max` termijnen ending at `current`
 * (`chartPeriods`: never a future one, no leading empty ones). Day = the outing's date, an undated outing on the
 * earliest `countingDate` of its spendings. Trips (`isTrip`) are left out entirely, also when deciding which names
 * recur: their totals would flatten the chart (Trips card). One series per recurring name (`recurringNames` of the
 * single-day outings; dated outing with that name), sorted by name, then every other outing together as
 * `OTHER_OUTINGS`; empty series left out. Refunded nights (total 0 or less) stay in: the axis is linear. Pass `counted`
 * spendings (euros) so excluded categories and pots stay out.
 */
export function outingNights(
  spendings: { date: string; amount: number; outingId: number | null }[],
  outings: { id: number; name: string; date: string | null; endDate?: string | null }[],
  cycle: Cycle | undefined,
  current: Period,
  max = CHART_TERMS,
): { periods: Period[]; series: OutingNightSeries[] } {
  const trips = new Set(outings.filter(isTrip).map((outing) => outing.id));
  const single = outings.filter((outing) => !trips.has(outing.id));
  const names = recurringNames(single);
  const byId = new Map(single.map((outing) => [outing.id, outing]));
  const dates = outingDates(single);
  const perOuting = new Map<number, { day: Day; total: number }>();
  for (const s of spendings) {
    if (s.outingId === null || trips.has(s.outingId)) continue;
    // A dated outing's spendings all count on its date, so the earliest counting day is that date.
    const day = parseDay(countingDate(s, dates));
    const night = perOuting.get(s.outingId);
    if (night) {
      night.day = Math.min(night.day, day);
      night.total += cents(s.amount);
    } else {
      perOuting.set(s.outingId, { day, total: cents(s.amount) });
    }
  }
  const all = [...perOuting].map(([outingId, night]) => ({ outingId, ...night }));
  const periods = chartPeriods(cycle, [{ name: "", points: all }], current, max);
  if (periods.length === 0) return { periods, series: [] };
  const from = periods[0].start;
  const to = periods.at(-1)!.end;
  const shown = all.filter((night) => night.day >= from && night.day <= to);

  const nameCount = new Map<string, number>();
  for (const night of shown) {
    const outing = byId.get(night.outingId);
    if (outing) nameCount.set(outingKey(outing.name), (nameCount.get(outingKey(outing.name)) ?? 0) + 1);
  }
  const groups = new Map<string, OutingNight[]>([...names].sort((a, b) => a.localeCompare(b, "nl")).map((name) => [name, []]));
  const rest: OutingNight[] = [];
  for (const night of shown) {
    const outing = byId.get(night.outingId);
    const label = outingLabel({
      id: night.outingId,
      name: outing?.name ?? "",
      date: outing?.date ?? null,
      known: outing !== undefined,
      sharedName: outing !== undefined && (nameCount.get(outingKey(outing.name)) ?? 0) > 1,
    });
    const key = outing?.date != null ? outingKey(outing.name) : null;
    ((key === null ? undefined : groups.get(key)) ?? rest).push({ ...night, label });
  }
  const byDay = (a: OutingNight, b: OutingNight) => a.day - b.day || a.outingId - b.outingId;
  return {
    periods,
    series: [
      ...[...groups].filter(([, nights]) => nights.length > 0).map(([name, nights]) => ({ name, nights: nights.sort(byDay) })),
      ...(rest.length > 0 ? [{ name: OTHER_OUTINGS, nights: rest.sort(byDay) }] : []),
    ],
  };
}
