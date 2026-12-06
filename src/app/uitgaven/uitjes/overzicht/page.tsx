import { AddToggle } from "@/components/add-toggle";
import { MultiLineChart } from "@/components/line-chart";
import { PieChart } from "@/components/pie-chart";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { greenScale } from "@/lib/colors";
import {
  chartPeriods,
  lastPeriods,
  outingsSummary,
  outingTotals,
  periodTotals,
  recurringOutings,
  trendHref,
} from "@/lib/finance/outing-trend";
import { periodAt } from "@/lib/finance/period";
import { dateCompact, money, periodLabel } from "@/lib/format";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import Link from "next/link";
import { OutingForm } from "../_components/outing-form";
import { OutingViewNav, SegmentNav } from "../_components/segment-nav";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Uitjes overzicht" };

const PATH = "/uitgaven/uitjes/overzicht";

/** `?periode=` choices for the totals and the pie; the first is the default. */
const ranges = [
  { param: "alles", label: "Alles", count: 0 },
  { param: "termijn", label: "Deze termijn", count: 1 },
  { param: "3", label: "3 termijnen", count: 3 },
  { param: "6", label: "6 termijnen", count: 6 },
  { param: "12", label: "12 termijnen", count: 12 },
] as const;

const ONE_OFF = "Eenmalig";

const share = (part: number, total: number): string => (total > 0 ? `${Math.round((part / total) * 100)}%` : "–");

export default async function OutingsOverviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { periode } = await searchParams;
  const range = ranges.find((r) => r.param === periode) ?? ranges[0];
  const today = getToday();
  const cycle = repository.periodCycle();
  const current = periodAt(cycle, today);
  const outings = repository.listOutings();
  const totals = outingTotals(repository.listSpendings().filter((s) => s.outingId !== null));
  const recurring = recurringOutings(outings, totals);

  // Colors follow the all-time ranking, so a name keeps its green whatever the range: vivid for the biggest.
  const allTime = outingsSummary(outings, totals, recurring);
  const palette = greenScale(allTime.recurring.length + 1).reverse();
  const colorOf = new Map(allTime.recurring.map((row, i) => [row.name, palette[i]]));
  const oneOffColor = palette.at(-1)!;

  const bounds = range.count === 0 ? undefined : lastPeriods(cycle, current, range.count);
  const summary = bounds ? outingsSummary(outings, totals, recurring, bounds) : allTime;
  const rangeText = bounds
    ? range.count === 1
      ? `deze termijn (${periodLabel(current, today)})`
      : `de laatste ${range.count} termijnen (${periodLabel(bounds, today)})`
    : "totaal";

  const periods = chartPeriods(cycle, recurring, current);
  const series = periodTotals(recurring, periods).map((s) => ({
    key: s.name,
    label: s.name,
    color: colorOf.get(s.name),
    points: s.values.map((value, i) => ({ key: String(i), x: i, value })),
  }));

  return (
    <>
      <p className="text-muted-foreground">
        Wat uitjes kosten: per terugkerend uitje, verdeling en verloop per termijn.
      </p>

      <AddToggle title="Nieuw uitje" form={<OutingForm />} toolbar={<OutingViewNav active="overzicht" />} />

      {allTime.count === 0 ? (
        <p className="text-muted-foreground text-sm">Nog geen uitjes.</p>
      ) : (
        <>
          <SegmentNav
            label="Periode"
            segments={ranges.map((r) => ({
              href: r === ranges[0] ? PATH : `${PATH}?periode=${r.param}`,
              label: r.label,
              active: r === range,
            }))}
          />

          <Card>
            <CardHeader>
              <CardTitle>Terugkerende uitjes</CardTitle>
              <CardDescription>
                {summary.count === 0
                  ? `Geen uitjes in ${rangeText}.`
                  : `${money(summary.total)} aan ${summary.count} uitjes in ${rangeText}: ${share(summary.recurringTotal, summary.total)} terugkerend, ${share(summary.oneOff.total, summary.total)} eenmalig.`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {summary.recurring.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  Geen terugkerende uitjes{bounds ? " in deze periode" : ""}: daarvoor zijn minstens twee uitjes met
                  dezelfde naam en een datum nodig.
                </p>
              ) : (
                <ul className="divide-y text-sm tabular-nums">
                  <li className="text-muted-foreground grid grid-cols-[1fr_auto_auto_auto] gap-x-4 pb-2 text-xs">
                    <span>Uitje</span>
                    <span className="w-10 text-right">Keer</span>
                    <span className="w-24 text-right">Gemiddeld</span>
                    <span className="w-24 text-right">Totaal</span>
                  </li>
                  {summary.recurring.map((row) => (
                    <li key={row.name} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-4 py-2">
                      <Link href={trendHref(row.name)} className="flex min-w-0 items-center gap-2 hover:underline">
                        <span
                          className="size-3 shrink-0 rounded-sm"
                          style={{ backgroundColor: colorOf.get(row.name) }}
                        />
                        <span className="truncate">{row.name}</span>
                      </Link>
                      <span className="text-muted-foreground w-10 text-right">{row.count}×</span>
                      <span className="text-muted-foreground w-24 text-right">{money(row.average)}</span>
                      <span className="w-24 text-right font-medium">{money(row.total)}</span>
                    </li>
                  ))}
                  <li className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 py-2">
                    <span>Terugkerend samen</span>
                    <span className="text-muted-foreground w-10 text-right">
                      {summary.recurring.reduce((acc, row) => acc + row.count, 0)}×
                    </span>
                    <span className="text-muted-foreground w-24 text-right">
                      {share(summary.recurringTotal, summary.total)}
                    </span>
                    <span className="w-24 text-right font-medium">{money(summary.recurringTotal)}</span>
                  </li>
                  <li className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 py-2">
                    <span>{ONE_OFF}</span>
                    <span className="text-muted-foreground w-10 text-right">{summary.oneOff.count}×</span>
                    <span className="text-muted-foreground w-24 text-right">
                      {share(summary.oneOff.total, summary.total)}
                    </span>
                    <span className="w-24 text-right font-medium">{money(summary.oneOff.total)}</span>
                  </li>
                  <li className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 pt-2 font-semibold">
                    <span>Totaal</span>
                    <span className="w-10 text-right">{summary.count}×</span>
                    <span className="w-24" />
                    <span className="w-24 text-right">{money(summary.total)}</span>
                  </li>
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Verdeling</CardTitle>
              <CardDescription>
                Aandeel per terugkerend uitje in {rangeText}; de rest als {ONE_OFF}.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <PieChart
                title="Verdeling van uitgaven aan uitjes"
                colors={palette}
                slices={[
                  ...summary.recurring.map((row) => ({
                    key: row.name,
                    label: row.name,
                    value: row.total,
                    color: colorOf.get(row.name),
                  })),
                  {
                    key: ONE_OFF,
                    label: ONE_OFF,
                    value: summary.oneOff.total,
                    color: oneOffColor,
                  },
                ]}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Per termijn</CardTitle>
              <CardDescription>
                {periods.length === 0
                  ? "Nog geen terugkerende uitjes in de laatste 12 termijnen."
                  : `Totaal per termijn van elk terugkerend uitje, de laatste ${periods.length === 1 ? "termijn" : `${periods.length} termijnen`}.`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <MultiLineChart
                title="Terugkerende uitjes per termijn"
                series={series}
                colors={palette}
                xDomain={periods.length > 1 ? [0, periods.length - 1] : undefined}
                xLabel={(i) => dateCompact(periods[i].start)}
                pointLabel={(i) => periodLabel(periods[i], today)}
              />
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}
