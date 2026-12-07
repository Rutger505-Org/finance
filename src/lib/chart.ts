import { parseDay } from "./finance/dates";
import { money, moneyRounded } from "./format";

/** Pure helpers for the shared charts (`src/components/charts`). Values are cents. */

/** 1, 2, 2.5 or 5 times a power of ten, at least `raw`. */
function niceStep(raw: number): number {
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * power >= raw - 1e-9) ?? 10;
  return step * power;
}

/**
 * Round ticks covering all values in about `target` intervals. With `includeZero` (line charts) they cover 0 and span
 * at least 0 to 100; without (a balance) they hug the values, at least €100 wide around a flat line.
 */
export function niceTicks(values: number[], target = 5, includeZero = true): number[] {
  let low = includeZero ? Math.min(0, ...values) : Math.min(...values);
  let high = includeZero ? Math.max(low + 100, ...values) : Math.max(...values);
  if (!includeZero && high - low < 100) {
    const middle = (low + high) / 2;
    low = middle - 5000;
    high = middle + 5000;
  }
  const step = Math.max(1, niceStep((high - low) / target));
  const ticks: number[] = [];
  for (let tick = Math.floor(low / step) * step; tick < high + step; tick += step) {
    ticks.push(tick);
    if (tick >= high && ticks.length >= 2) break;
  }
  return ticks;
}

/**
 * Ticks (cents, ascending) for a log y axis over the positive `values` (0 and less can't be drawn on it): 1, 2 and
 * 5 times powers of ten from just below the smallest to just above the largest. More than `max` of those: the two
 * ends and only the powers of ten between them (none too close to an end, so labels don't overlap). Empty without a
 * positive value.
 */
export function logTicks(values: number[], max = 6): number[] {
  const positive = values.filter((value) => value > 0);
  if (positive.length === 0) return [];
  const low = Math.min(...positive);
  const high = Math.max(...positive);
  const decades: number[] = [];
  for (let d = Math.floor(Math.log10(low)); d <= Math.ceil(Math.log10(high)); d++) decades.push(10 ** d);
  if (decades.length === 1) decades.push(decades[0] * 10);
  const fine = decades.flatMap((d) => [d, 2 * d, 5 * d]);
  const from = fine.findLast((tick) => tick <= low)!;
  const to = fine.find((tick) => tick >= high && tick > from)!;
  const ticks = fine.filter((tick) => tick >= from && tick <= to);
  if (ticks.length <= max) return ticks;
  const apart = (a: number, b: number) => Math.abs(Math.log10(a / b)) >= 0.35;
  return [from, ...decades.filter((d) => d > from && d < to && apart(d, from) && apart(d, to)), to];
}

/** Runs of consecutive points with a positive y: what a log axis can draw, 0 and less leave a gap. */
export function positiveRuns<P extends { y: number }>(points: P[]): P[][] {
  const runs: P[][] = [];
  let run: P[] = [];
  for (const point of points) {
    if (point.y > 0) {
      run.push(point);
    } else if (run.length > 0) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length > 0) runs.push(run);
  return runs;
}

/** Log10 map from `domain` (positive) to `range`. */
export function scaleLog([d0, d1]: [number, number], range: [number, number]): (value: number) => number {
  const linear = scaleLinear([Math.log10(d0), Math.log10(d1)], range);
  return (value) => linear(Math.log10(value));
}

/** Axis labels for money ticks: whole euros when every tick is, else with cents. */
export const moneyTicks = (ticks: number[]): string[] =>
  ticks.map(ticks.every((tick) => tick % 100 === 0) ? moneyRounded : money);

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

/** The expected balance at the end of a day; null before the first checkpoint. */
export interface BalancePoint {
  /** YYYY-MM-DD */
  date: string;
  balance: number | null;
}

/** A counted balance; `expected` is what the walk expected at that moment (null for the first checkpoint). */
export interface BalanceCheckpoint {
  date: string;
  /** HH:MM, null = end of the day. */
  time: string | null;
  amount: number;
  expected: number | null;
  difference: number | null;
}

/**
 * x (continuous time, in days) of a checkpoint: day d ends at x = d, so a timed checkpoint sits at its time of day
 * between d - 1 and d, an untimed one at the end of its day.
 */
export function checkpointX(checkpoint: { date: string; time: string | null }): number {
  const day = parseDay(checkpoint.date);
  if (!checkpoint.time) return day;
  const [hours = 0, minutes = 0] = checkpoint.time.split(":").map(Number);
  return day - 1 + (hours * 60 + minutes) / 1440;
}

/**
 * Corners of the balance line over continuous time (x in days, `checkpointX`): every day's end, and per checkpoint in
 * range a vertical step from what was expected to the counted amount (the walk resets there). Starts at the first
 * known day or checkpoint; empty without a known balance.
 */
export function balanceLine(points: BalancePoint[], checkpoints: BalanceCheckpoint[]): { x: number; y: number }[] {
  const known = points.filter((point) => point.balance !== null);
  if (known.length === 0) return [];
  const dates = new Set(points.map((point) => point.date));
  const first = parseDay(known[0].date);
  const corners = [
    ...checkpoints
      .filter((checkpoint) => dates.has(checkpoint.date))
      .flatMap((checkpoint) => {
        const x = checkpointX(checkpoint);
        const step =
          checkpoint.expected === null || checkpoint.expected === checkpoint.amount
            ? []
            : [{ x, y: checkpoint.expected, rank: 0 }];
        return [...step, { x, y: checkpoint.amount, rank: 1 }];
      })
      .filter((corner) => corner.x >= first - 1),
    ...known.map((point) => ({ x: parseDay(point.date), y: point.balance!, rank: 2 })),
  ];
  // Expected before amount; a day's end after its checkpoints.
  return corners.sort((a, b) => a.x - b.x || a.rank - b.rank).map(({ x, y }) => ({ x, y }));
}
