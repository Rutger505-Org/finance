import { logTicks, niceTicks } from "@/lib/chart";
import { money } from "@/lib/format";
import { ChartEmpty } from "./parts";
import { XYChart, type XYHover } from "./xy-chart";

export interface EventPoint {
  key: string;
  /** Any number on the x axis, normally a Day. */
  x: number;
  /** Cents. */
  value: number;
  /** Tooltip row label, e.g. the outing. */
  label: string;
}

export interface EventSeries {
  key: string;
  label: string;
  color: string;
  points: EventPoint[];
}

/**
 * Events (cents) per series, a line with a dot per event, e.g. every night of one recurring outing. Unlike
 * `MultiLineChart`, each point keeps its own tooltip label and a series may have several points on one x. Hover shows
 * every point on the nearest x. With `logScale`, 0 and less can't be drawn (left out of the line, still in the
 * tooltip); linear without a positive value.
 */
export function EventLineChart({
  title,
  series,
  xDomain,
  xTicks,
  pointLabel,
  logScale = false,
  height,
  legend = true,
}: {
  title: string;
  series: EventSeries[];
  xDomain: [number, number];
  /** Candidate x labels, e.g. termijn starts. */
  xTicks: { x: number; label: string }[];
  /** Tooltip title for an x value. */
  pointLabel: (x: number) => string;
  logScale?: boolean;
  /** Svg height in px; default `CHART_HEIGHT`. */
  height?: number;
  /** Off when the series is named elsewhere, e.g. one series per small chart under its own title. */
  legend?: boolean;
}) {
  const all = series.flatMap((s) => s.points);
  if (all.length === 0) return <ChartEmpty />;
  const log = logScale && all.some((p) => p.value > 0);
  const xs = [...new Set(all.map((p) => p.x))].sort((a, b) => a - b);
  const hovers: XYHover[] = xs.map((x) => {
    const at = series.flatMap((s) => s.points.filter((p) => p.x === x).map((point) => ({ s, point })));
    return {
      x,
      title: pointLabel(x),
      rows: at.map(({ s, point }) => ({
        key: `${s.key}:${point.key}`,
        label: point.label,
        value: money(point.value),
        color: s.color,
        shape: "line" as const,
      })),
      dots: at
        .filter(({ point }) => !log || point.value > 0)
        .map(({ s, point }) => ({
          key: `${s.key}:${point.key}`,
          y: point.value,
          color: s.color,
        })),
    };
  });
  return (
    <XYChart
      title={title}
      lines={series.map((s) => ({
        key: s.key,
        color: s.color,
        dots: true,
        points: s.points
          .filter((p) => !log || p.value > 0)
          .sort((a, b) => a.x - b.x)
          .map((p) => ({ x: p.x, y: p.value })),
      }))}
      hovers={hovers}
      xTicks={xTicks}
      xDomain={xDomain}
      yTicks={log ? logTicks(all.map((p) => p.value)) : niceTicks(all.map((p) => p.value))}
      yLog={log}
      height={height}
      legend={
        legend
          ? series.map((s) => ({
              key: s.key,
              label: s.label,
              color: s.color,
              shape: "line" as const,
            }))
          : undefined
      }
    />
  );
}
