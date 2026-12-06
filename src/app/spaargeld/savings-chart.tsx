import { MultiLineChart, type LineSeries } from "@/components/charts";
import { assignColors } from "@/lib/colors";
import type { Day } from "@/lib/finance/dates";
import type { ProjectionPoint, SavingsProjection } from "@/lib/finance/savings-projection";
import { dateLong, monthCompact, monthNames } from "@/lib/format";
import { toYMD } from "@/lib/finance/dates";

const TOTAL = "total";

/** Balance per savings account and the total, per month: real up to today, dashed after it (planned). */
export function SavingsChart({ projection }: { projection: SavingsProjection }) {
  const { today } = projection;
  const colors = assignColors([TOTAL, ...projection.lines.map((line) => `account-${line.accountId}`)]);
  const points = (key: string, list: ProjectionPoint[]) =>
    list.map((p) => ({ key: `${key}-${p.day}`, x: p.day, value: p.value }));
  const series: LineSeries[] = [
    ...projection.lines.map((line): LineSeries => {
      const key = `account-${line.accountId}`;
      return line.counts
        ? { key, label: line.name, points: points(key, line.points), color: colors.get(key), dashedFrom: today }
        : { key, label: `${line.name} (telt niet mee)`, points: points(key, line.points), muted: true };
    }),
  ];
  if (projection.lines.length > 1) {
    series.unshift({ key: TOTAL, label: "Totaal", points: points(TOTAL, projection.total), color: colors.get(TOTAL), dashedFrom: today });
  }
  const pointLabel = (x: Day) => {
    if (x === today) return `Vandaag, ${dateLong(x)}`;
    const { year, month } = toYMD(x);
    return `Eind ${monthNames[month - 1]} ${year}${x > today ? " (gepland)" : ""}`;
  };
  return (
    <MultiLineChart
      title="Verloop spaargeld"
      series={series}
      xLabel={(x) => (x === today ? "vandaag" : monthCompact(x))}
      pointLabel={pointLabel}
    />
  );
}
