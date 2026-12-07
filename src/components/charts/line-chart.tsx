import { logTicks, niceTicks, positiveRuns } from "@/lib/chart";
import { MUTED_COLOR, paletteColor } from "@/lib/colors";
import type { Day } from "@/lib/finance/dates";
import { dateCompact, dateLong, money } from "@/lib/format";
import { ChartEmpty } from "./parts";
import { XYChart, type XYHover, type XYLine } from "./xy-chart";

export interface LinePoint {
  key: string;
  day: Day;
  /** Cents. */
  value: number;
}

export interface SeriesPoint {
  key: string;
  /** Any number on the x axis: a Day, a day of the termijn, an index, ... */
  x: number;
  /** Cents. */
  value: number;
}

export interface LineSeries {
  key: string;
  label: string;
  points: SeriesPoint[];
  /** Defaults to the next palette color (muted: neutral grey). */
  color?: string;
  /** Dashed and without dots, e.g. a comparison. */
  muted?: boolean;
  /** Drawn dashed (without dots) after this x, e.g. a projection after today. */
  dashedFrom?: number;
}

/** Line chart of values (cents) over days, x scaled by date, y from 0. */
export function LineChart({ points, title }: { points: LinePoint[]; title: string }) {
  return (
    <MultiLineChart
      title={title}
      series={[{ key: "line", label: title, points: points.map((p) => ({ key: p.key, x: p.day, value: p.value })) }]}
      xLabel={dateCompact}
      pointLabel={dateLong}
    />
  );
}

/**
 * One or more lines (cents) over a shared numeric x axis, y from 0 (or logarithmic); a legend when there is more than
 * one series. Hover shows every series' value at the nearest x. Works in server and client components.
 */
export function MultiLineChart({
  series,
  title,
  xLabel,
  pointLabel = xLabel,
  xDomain,
  logScale = false,
}: {
  series: LineSeries[];
  title: string;
  /** Axis label for an x value. */
  xLabel: (x: number) => string;
  /** Tooltip title for an x value; defaults to `xLabel`. */
  pointLabel?: (x: number) => string;
  /** Fixed x range, e.g. a whole termijn; defaults to the data. */
  xDomain?: [number, number];
  /**
   * Logarithmic y axis, so small lines stay readable next to a big one. 0 and less can't be drawn on it: a gap in
   * the line (the tooltip still shows the value). Linear when no value is positive.
   */
  logScale?: boolean;
}) {
  const all = series.flatMap((s) => s.points);
  if (all.length === 0) return <ChartEmpty />;
  const log = logScale && all.some((p) => p.value > 0);

  let next = 0;
  const lines = series.map((s) => ({
    ...s,
    color: s.color ?? (s.muted ? MUTED_COLOR : paletteColor(next++)),
    sorted: [...s.points].sort((a, b) => a.x - b.x),
  }));
  const xs = [...new Set(all.map((p) => p.x))].sort((a, b) => a - b);
  const many = series.length > 1;
  const hovers: XYHover[] = xs.map((x) => {
    const at = lines.flatMap((line) => {
      const point = line.sorted.find((p) => p.x === x);
      return point ? [{ line, point }] : [];
    });
    return {
      x,
      title: pointLabel(x),
      rows: at.map(({ line, point }) => ({
        key: line.key,
        label: many ? line.label : "Totaal",
        value: money(point.value),
        color: many ? line.color : undefined,
        shape: line.muted ? ("dashed" as const) : ("line" as const),
      })),
      dots: at
        .filter(({ point }) => !log || point.value > 0)
        .map(({ line, point }) => ({ key: line.key, y: point.value, color: line.color })),
    };
  });

  const xyLines = lines.flatMap((line): XYLine[] => {
    const points = line.sorted.map((p) => ({ x: p.x, y: p.value }));
    const from = line.dashedFrom;
    if (line.muted || from === undefined || !points.some((p) => p.x > from)) {
      return [{ key: line.key, color: line.color, dashed: line.muted, dots: !line.muted, points }];
    }
    const solid = points.filter((p) => p.x <= from);
    // The dashed part starts at the last solid point, so the line stays connected.
    const dashed = [...solid.slice(-1), ...points.filter((p) => p.x > from)];
    return [
      ...(solid.length ? [{ key: line.key, color: line.color, dots: true, points: solid }] : []),
      { key: `${line.key}:dashed`, color: line.color, dashed: true, points: dashed },
    ];
  });

  return (
    <XYChart
      title={title}
      lines={
        log
          ? xyLines.flatMap((line) =>
              positiveRuns(line.points).map((points, i) => ({ ...line, key: `${line.key}:${i}`, points })),
            )
          : xyLines
      }
      hovers={hovers}
      xTicks={xs.map((x) => ({ x, label: xLabel(x) }))}
      xDomain={xDomain ?? [xs[0], xs.at(-1)!]}
      yTicks={log ? logTicks(all.map((p) => p.value)) : niceTicks(all.map((p) => p.value))}
      yLog={log}
      legend={
        many
          ? lines.map((line) => ({ key: line.key, label: line.label, color: line.color, shape: line.muted ? "dashed" : "line" }))
          : undefined
      }
    />
  );
}
