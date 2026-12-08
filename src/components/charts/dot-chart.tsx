import { logTicks, niceTicks } from "@/lib/chart";
import { money } from "@/lib/format";
import { ChartEmpty } from "./parts";
import { XYChart, type XYHover } from "./xy-chart";

export interface DotPoint {
  key: string;
  /** Any number on the x axis, normally a Day. */
  x: number;
  /** Cents. */
  value: number;
  /** Tooltip row label, e.g. the outing. */
  label: string;
}

export interface DotSeries {
  key: string;
  label: string;
  color: string;
  points: DotPoint[];
}

/**
 * Loose events (cents) as dots, no lines: each point is its own thing (one outing), not a value that runs on to the
 * next one. A colour and legend entry per series; hover shows every point on the nearest x with its own label. With
 * `logScale`, 0 and less can't be drawn (left out of the dots, still in the tooltip); linear without a positive value.
 */
export function DotChart({
  title,
  series,
  xDomain,
  xTicks,
  pointLabel,
  logScale = false,
}: {
  title: string;
  series: DotSeries[];
  xDomain: [number, number];
  /** Candidate x labels, e.g. termijn starts. */
  xTicks: { x: number; label: string }[];
  /** Tooltip title for an x value. */
  pointLabel: (x: number) => string;
  logScale?: boolean;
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
        shape: "dot" as const,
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
        noLine: true,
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
      legend={series.map((s) => ({
        key: s.key,
        label: s.label,
        color: s.color,
        shape: "dot",
      }))}
    />
  );
}
