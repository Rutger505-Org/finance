import { outingLabel } from "../format";
import { parseDay, type Day } from "./dates";
import { shiftPeriod, type Period } from "./period";
import type { Cycle } from "./schemas";
import { sum } from "./spending";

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

/** One outing occurrence (a night) on the recurring-outings chart; `total` in cents. */
export interface OutingNight {
  outingId: number;
  day: Day;
  total: number;
  /** `outingLabel`: the name, with its date when another night shown has the same name (like the pies). */
  label: string;
}

/** A recurring name with its nights sorted by day. */
export interface OutingNightSeries {
  name: string;
  nights: OutingNight[];
}

/** A multi-day outing (a trip): it has an end date (stored null when equal to the date). */
export const isTrip = (outing: { endDate?: string | null }): boolean => outing.endDate != null;

/**
 * THE recurring outings: names shared by two or more dated single-day outings (`recurringNames` without trips, so a
 * trip never makes a name recur). Used by the recurring chart, its table and the Uitgaven outing card.
 */
export const recurringSingleDayNames = (
  outings: { id: number; name: string; date: string | null; endDate?: string | null }[],
): Set<string> => recurringNames(outings.filter((outing) => !isTrip(outing)));

/** How an outing counts on Uitgaven and Uitjes: a trip, a recurring night or a one-off. */
export type OutingKind = "recurring" | "oneOff" | "trip";

/**
 * Kind of an outing by id: a trip (`isTrip`), a dated single-day outing with a recurring name
 * (`recurringSingleDayNames`), else a one-off (undated and unknown outings too).
 */
export function outingKinds(
  outings: { id: number; name: string; date: string | null; endDate?: string | null }[],
): (outingId: number) => OutingKind {
  const names = recurringSingleDayNames(outings);
  const byId = new Map(outings.map((outing) => [outing.id, outing]));
  return (outingId) => {
    const outing = byId.get(outingId);
    if (outing === undefined) return "oneOff";
    if (isTrip(outing)) return "trip";
    return outing.date !== null && names.has(outingKey(outing.name)) ? "recurring" : "oneOff";
  };
}

/**
 * Every recurring night (`outingKinds`) with its own total (cents) on its date, one series per recurring name, sorted
 * by name, for the last `max` termijnen ending at `last` (`chartPeriods`: no leading termijnen without a night).
 * One-offs and trips are left out: their totals would flatten the nights. Refunded nights (total 0 or less) stay in:
 * the axis is linear. Pass `counted` spendings (euros) so excluded categories and pots stay out.
 */
export function outingNights(
  spendings: { date: string; amount: number; outingId: number | null }[],
  outings: { id: number; name: string; date: string | null; endDate?: string | null }[],
  cycle: Cycle | undefined,
  last: Period,
  max = CHART_TERMS,
): { periods: Period[]; series: OutingNightSeries[] } {
  const kindOf = outingKinds(outings);
  const byId = new Map(outings.map((outing) => [outing.id, outing]));
  const perOuting = new Map<number, number>();
  for (const s of spendings) {
    if (s.outingId === null || kindOf(s.outingId) !== "recurring") continue;
    perOuting.set(s.outingId, (perOuting.get(s.outingId) ?? 0) + cents(s.amount));
  }
  // Recurring outings are dated: all their spendings count on that date (`countingDate`).
  const all = [...perOuting].map(([outingId, total]) => ({
    outingId,
    day: parseDay(byId.get(outingId)!.date!),
    total,
    name: outingKey(byId.get(outingId)!.name),
  }));
  const periods = chartPeriods(cycle, [{ name: "", points: all }], last, max);
  if (periods.length === 0) return { periods, series: [] };
  const from = periods[0].start;
  const to = periods.at(-1)!.end;

  const groups = new Map<string, OutingNight[]>();
  for (const night of all.filter((n) => n.day >= from && n.day <= to)) {
    const nights = groups.get(night.name) ?? [];
    nights.push({ outingId: night.outingId, day: night.day, total: night.total, label: "" });
    groups.set(night.name, nights);
  }
  return {
    periods,
    series: [...groups]
      .sort(([a], [b]) => a.localeCompare(b, "nl"))
      .map(([name, nights]) => ({
        name,
        nights: nights
          .sort((a, b) => a.day - b.day || a.outingId - b.outingId)
          .map((night) => ({
            ...night,
            label: outingLabel({
              id: night.outingId,
              name,
              date: byId.get(night.outingId)!.date,
              known: true,
              sharedName: nights.length > 1,
            }),
          })),
      })),
  };
}
