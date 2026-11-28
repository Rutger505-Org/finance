import { MultiLineChart } from "@/components/line-chart";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { daysInMonth, toYMD } from "@/lib/finance/dates";
import type { MonthComparison } from "@/lib/finance/insights";
import { money, monthNames } from "@/lib/format";
import Link from "next/link";

const names = (comparison: MonthComparison) => ({
  thisName: monthNames[toYMD(comparison.thisMonth).month - 1],
  lastName: monthNames[toYMD(comparison.lastMonth).month - 1],
});

/** "€x meer/minder dan <vorige maand> op dag n. Gemiddeld €y per dag." */
export function MonthDifference({ comparison }: { comparison: MonthComparison }) {
  const { total, lastMonthSoFar, dailyAverage, current } = comparison;
  const { lastName } = names(comparison);
  const difference = total - lastMonthSoFar;
  return (
    <>
      {difference === 0
        ? `Precies evenveel als ${lastName} op dag ${current.length}.`
        : `${money(Math.abs(difference))} ${difference > 0 ? "meer" : "minder"} dan ${lastName} op dag ${current.length} (${money(lastMonthSoFar)}).`}{" "}
      Gemiddeld {money(dailyAverage)} per dag.
    </>
  );
}

/** Cumulative per day of month: this month against last month. */
export function MonthChart({ comparison }: { comparison: MonthComparison }) {
  const { current, previous } = comparison;
  const { thisName, lastName } = names(comparison);
  const { year, month } = toYMD(comparison.thisMonth);
  const length = Math.max(previous.length, daysInMonth(year, month));
  return (
    <MultiLineChart
      title={`Opgeteld per dag: ${thisName} tegenover ${lastName}`}
      xDomain={[1, length]}
      xLabel={(x) => String(x)}
      pointLabel={(x) => `dag ${x}`}
      series={[
        { key: "current", label: thisName, points: current.map((p) => ({ key: String(p.x), ...p })) },
        { key: "previous", label: lastName, muted: true, points: previous.map((p) => ({ key: String(p.x), ...p })) },
      ]}
    />
  );
}

/** Spent this month vs the same point last month, cumulative per day. */
export function MonthCard({ comparison }: { comparison: MonthComparison }) {
  const { total, lastMonthTotal, previous } = comparison;
  if (total === 0 && lastMonthTotal === 0 && previous.every((p) => p.value === 0)) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Deze maand</CardTitle>
          <CardDescription>Nog geen uitgaven deze of vorige maand.</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardDescription>Deze maand uitgegeven</CardDescription>
        <CardTitle className="text-2xl tabular-nums">{money(total)}</CardTitle>
        <CardDescription>
          <MonthDifference comparison={comparison} />{" "}
          <Link href="/uitgaven" className="underline">
            Uitgaven
          </Link>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <MonthChart comparison={comparison} />
      </CardContent>
    </Card>
  );
}
