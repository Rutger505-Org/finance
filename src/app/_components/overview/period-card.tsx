import { MultiLineChart } from "@/components/charts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { PeriodComparison } from "@/lib/finance/insights";
import { periodLength } from "@/lib/finance/period";
import { money } from "@/lib/format";
import Link from "next/link";

/** How the chosen termijn and the one before it are called: "deze/vorige" for the current one. */
export const termNames = (isCurrent: boolean) =>
  isCurrent ? { chosen: "Deze termijn", previous: "Vorige termijn" } : { chosen: "Gekozen termijn", previous: "Termijn ervoor" };

/** "€x meer/minder dan vorige termijn op dag n. Gemiddeld €y per dag." */
export function PeriodDifference({ comparison, isCurrent }: { comparison: PeriodComparison; isCurrent: boolean }) {
  const { total, previousSoFar, dailyAverage, current } = comparison;
  const difference = total - previousSoFar;
  const previous = termNames(isCurrent).previous.toLowerCase();
  return (
    <>
      {difference === 0
        ? `Precies evenveel als ${previous} op dag ${current.length}.`
        : `${money(Math.abs(difference))} ${difference > 0 ? "meer" : "minder"} dan ${previous} op dag ${current.length} (${money(previousSoFar)}).`}{" "}
      Gemiddeld {money(dailyAverage)} per dag.
    </>
  );
}

/** Cumulative per day of the termijn: the chosen one against the one before it. */
export function PeriodChart({ comparison, isCurrent }: { comparison: PeriodComparison; isCurrent: boolean }) {
  const { current, previous } = comparison;
  const length = Math.max(previous.length, periodLength(comparison.period));
  const names = termNames(isCurrent);
  return (
    <MultiLineChart
      title={`Opgeteld per dag van de termijn: ${names.chosen.toLowerCase()} tegenover ${names.previous.toLowerCase()}`}
      xDomain={[1, length]}
      xLabel={(x) => String(x)}
      pointLabel={(x) => `dag ${x}`}
      series={[
        { key: "current", label: names.chosen, points: current.map((p) => ({ key: String(p.x), ...p })) },
        {
          key: "previous",
          label: names.previous,
          muted: true,
          points: previous.map((p) => ({ key: String(p.x), ...p })),
        },
      ]}
    />
  );
}

/**
 * Spent in the chosen termijn (up to today for the current one) vs the same point of the one before, cumulative per
 * day, with the termijn's losse inkomsten and netto like Uitgaven → Overzicht; `label` names the termijn, `href` links
 * to it on Uitgaven, `note` is an extra line under the comparison (e.g. what doesn't count).
 */
export function PeriodCard({
  comparison,
  label,
  isCurrent,
  received,
  href,
  note,
}: {
  comparison: PeriodComparison;
  label: string;
  isCurrent: boolean;
  /** Losse inkomsten in the same days, cents. */
  received: number;
  href: string;
  /** Extra line under the comparison, e.g. what doesn't count. */
  note?: string;
}) {
  const { total, previousTotal, previous } = comparison;
  const { chosen, previous: before } = termNames(isCurrent);
  if (total === 0 && previousTotal === 0 && received === 0 && previous.every((p) => p.value === 0)) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{chosen}</CardTitle>
          <CardDescription>
            Nog geen uitgaven in deze termijn of de {before.toLowerCase()} ({label}).
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardDescription>{chosen} uitgegeven ({label})</CardDescription>
        <CardTitle className="text-2xl tabular-nums">{money(total)}</CardTitle>
        <CardDescription>
          <PeriodDifference comparison={comparison} isCurrent={isCurrent} />
          {note && ` ${note}`}{" "}
          <Link href={href} className="underline">
            Uitgaven
          </Link>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <PeriodChart comparison={comparison} isCurrent={isCurrent} />
        <dl className="space-y-1 border-t pt-3 text-sm tabular-nums">
          <div className="flex justify-between gap-4">
            <dt>Losse inkomsten</dt>
            <dd>− {money(received)}</dd>
          </div>
          <div className="flex justify-between gap-4 font-semibold">
            <dt>Netto</dt>
            <dd>{money(total - received)}</dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}
