import { MultiLineChart } from "@/components/line-chart";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { PeriodComparison } from "@/lib/finance/insights";
import { periodLength } from "@/lib/finance/period";
import { money } from "@/lib/format";
import Link from "next/link";

/** "€x meer/minder dan vorige termijn op dag n. Gemiddeld €y per dag." */
export function PeriodDifference({ comparison }: { comparison: PeriodComparison }) {
  const { total, previousSoFar, dailyAverage, current } = comparison;
  const difference = total - previousSoFar;
  return (
    <>
      {difference === 0
        ? `Precies evenveel als vorige termijn op dag ${current.length}.`
        : `${money(Math.abs(difference))} ${difference > 0 ? "meer" : "minder"} dan vorige termijn op dag ${current.length} (${money(previousSoFar)}).`}{" "}
      Gemiddeld {money(dailyAverage)} per dag.
    </>
  );
}

/** Cumulative per day of the termijn: this one against the previous one. */
export function PeriodChart({ comparison }: { comparison: PeriodComparison }) {
  const { current, previous } = comparison;
  const length = Math.max(previous.length, periodLength(comparison.period));
  return (
    <MultiLineChart
      title="Opgeteld per dag van de termijn: deze tegenover vorige"
      xDomain={[1, length]}
      xLabel={(x) => String(x)}
      pointLabel={(x) => `dag ${x}`}
      series={[
        { key: "current", label: "Deze termijn", points: current.map((p) => ({ key: String(p.x), ...p })) },
        {
          key: "previous",
          label: "Vorige termijn",
          muted: true,
          points: previous.map((p) => ({ key: String(p.x), ...p })),
        },
      ]}
    />
  );
}

/** Spent this termijn vs the same point of the previous one, cumulative per day; `label` names this termijn. */
export function PeriodCard({
  comparison,
  label,
  note,
}: {
  comparison: PeriodComparison;
  label: string;
  /** Extra line under the comparison, e.g. what doesn't count. */
  note?: string;
}) {
  const { total, previousTotal, previous } = comparison;
  if (total === 0 && previousTotal === 0 && previous.every((p) => p.value === 0)) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Deze termijn</CardTitle>
          <CardDescription>Nog geen uitgaven deze of vorige termijn ({label}).</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardDescription>Deze termijn uitgegeven ({label})</CardDescription>
        <CardTitle className="text-2xl tabular-nums">{money(total)}</CardTitle>
        <CardDescription>
          <PeriodDifference comparison={comparison} />
          {note && ` ${note}`}{" "}
          <Link href="/uitgaven" className="underline">
            Uitgaven
          </Link>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <PeriodChart comparison={comparison} />
      </CardContent>
    </Card>
  );
}
