import { MultiLineChart, TermijnChart } from "@/components/charts";
import { parseDay, type Day } from "@/lib/finance/dates";
import { weekdayNames } from "@/lib/finance/insights";
import type { TrendComparisonDto, TrendDto } from "@/lib/finance/schemas";
import { dateCompact, dayRangeLabel, moneyEuros } from "@/lib/format";
import { cn } from "@/lib/utils";

const cents = (euros: number) => Math.round(euros * 100);
/** Spending more than before is the bad direction. */
export const trendTone = (difference: number | null) =>
  cn(difference !== null && difference > 0 && "text-red-400", difference !== null && difference < 0 && "text-green-400");

const days = (c: TrendComparisonDto) => parseDay(c.through) - parseDay(c.start) + 1;
const complete = (c: TrendComparisonDto) => c.through === c.end;

/** "+€ 5,00" / "−€ 5,00" against the earlier average, or a dash without one. */
export function TrendDifference({ comparison }: { comparison: TrendComparisonDto }) {
  const { difference } = comparison;
  if (difference === null) return <span className="text-muted-foreground">–</span>;
  return (
    <span className={trendTone(difference)}>
      {difference > 0 ? "+" : difference < 0 ? "−" : ""}
      {moneyEuros(Math.abs(difference))}
    </span>
  );
}

function Line({ label, comparison, point, unit }: { label: string; comparison: TrendComparisonDto; point: string; unit: [string, string] }) {
  const { soFar, average, difference, earlier } = comparison;
  return (
    <p>
      <span className="font-medium">
        {label}: {moneyEuros(soFar)}
      </span>
      {average === null || difference === null ? (
        <span className="text-muted-foreground"> · nog niets eerder om mee te vergelijken</span>
      ) : (
        <>
          {" · "}
          <span className={trendTone(difference)}>
            {difference === 0 ? "precies even veel" : `${moneyEuros(Math.abs(difference))} ${difference > 0 ? "meer" : "minder"}`}
          </span>{" "}
          dan {point}: gemiddeld {moneyEuros(average)} over {earlier.length} {earlier.length === 1 ? unit[0] : unit[1]}
        </>
      )}
    </p>
  );
}

/**
 * The termijn (and, when it's the current one, the week) so far against earlier ones at the same point, in words.
 * `isCurrent` says whether the termijn is under way.
 */
export function TrendLines({ trend, isCurrent, className }: { trend: TrendDto; isCurrent: boolean; className?: string }) {
  const { term, week } = trend;
  return (
    <div className={cn("space-y-1 text-sm", className)}>
      <Line
        label={isCurrent ? "Deze termijn tot nu" : "Deze termijn"}
        comparison={term}
        point={complete(term) ? "een termijn ervoor" : `eerdere termijnen op dag ${days(term)}`}
        unit={["termijn", "termijnen"]}
      />
      {isCurrent && (
        <Line
          label="Deze week tot nu"
          comparison={week}
          point={
            complete(week)
              ? "een week ervoor"
              : `eerdere weken t/m ${weekdayNames[days(week) - 1]}`
          }
          unit={["week", "weken"]}
        />
      )}
    </div>
  );
}

/** Spent per termijn: the earlier ones in full and the chosen one so far, one line per series. */
export function TrendTermChart({
  title,
  series,
  today,
}: {
  title: string;
  series: { key: string; label: string; trend: TrendDto }[];
  today: Day;
}) {
  const longest = series.reduce((a, b) => (b.trend.term.earlier.length > a.trend.term.earlier.length ? b : a));
  const periods = [...longest.trend.term.earlier, longest.trend.term].map((p) => ({ start: parseDay(p.start), end: parseDay(p.end) }));
  const values = (trend: TrendDto) => {
    const own = [...trend.term.earlier.map((t) => t.spent), trend.term.soFar].map(cents);
    return [...Array<number>(periods.length - own.length).fill(0), ...own];
  };
  return (
    <TermijnChart
      title={title}
      periods={periods}
      today={today}
      series={series.map((s) => ({ key: s.key, label: s.label, values: values(s.trend) }))}
    />
  );
}

/** Spent per calendar week: earlier weeks in full and this one so far, with the earlier average as a reference. */
export function TrendWeekChart({ title, trend, today }: { title: string; trend: TrendDto; today: Day }) {
  const { week } = trend;
  const weeks = [...week.earlier.map((w) => ({ ...w, value: w.spent })), { ...week, value: week.soFar }];
  const average = week.earlier.length ? week.earlier.reduce((total, w) => total + w.spent, 0) / week.earlier.length : null;
  return (
    <MultiLineChart
      title={title}
      series={[
        {
          key: "spent",
          label: "Uitgegeven",
          points: weeks.map((w, i) => ({ key: String(i), x: i, value: cents(w.value) })),
        },
        ...(average === null
          ? []
          : [
              {
                key: "average",
                label: "Gemiddelde week",
                muted: true,
                points: weeks.map((_, i) => ({ key: String(i), x: i, value: cents(average) })),
              },
            ]),
      ]}
      xDomain={weeks.length > 1 ? [0, weeks.length - 1] : undefined}
      xLabel={(i) => dateCompact(parseDay(weeks[i].start))}
      pointLabel={(i) => dayRangeLabel(parseDay(weeks[i].start), parseDay(weeks[i].end), today)}
    />
  );
}
