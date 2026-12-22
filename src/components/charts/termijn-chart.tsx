import type { Day } from "@/lib/finance/dates";
import type { Period } from "@/lib/finance/period";
import { dateCompact, periodLabel } from "@/lib/format";
import { MultiLineChart } from "./line-chart";

export interface TermijnSeries {
  key: string;
  label: string;
  /** Cents per termijn, aligned with `periods` (`periodTotals`). */
  values: number[];
  color?: string;
  /** A reference line (an average): neutral grey, dashed. */
  muted?: boolean;
}

/**
 * Lines per termijn (`chartPeriods` + `periodTotals`): x = the termijnen, labelled by their start, the tooltip by the
 * whole termijn. `logScale` for several series of very different size (see `MultiLineChart`).
 */
export function TermijnChart({
  title,
  periods,
  today,
  series,
  logScale,
}: {
  title: string;
  periods: Period[];
  today: Day;
  series: TermijnSeries[];
  logScale?: boolean;
}) {
  return (
    <MultiLineChart
      title={title}
      series={series.map((s) => ({
        key: s.key,
        label: s.label,
        color: s.color,
        muted: s.muted,
        points: s.values.map((value, i) => ({ key: String(i), x: i, value })),
      }))}
      xDomain={periods.length > 1 ? [0, periods.length - 1] : undefined}
      xLabel={(i) => dateCompact(periods[i].start)}
      pointLabel={(i) => periodLabel(periods[i], today)}
      logScale={logScale}
    />
  );
}
