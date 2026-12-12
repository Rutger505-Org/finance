import { EventLineChart } from "@/components/charts";
import { CHART_HEIGHT } from "@/components/charts/parts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CHART_TERMS, OTHER_OUTINGS, type OutingNightSeries } from "@/lib/finance/outing-trend";
import type { Period } from "@/lib/finance/period";
import { dateCompact, dateLong, lastTerms } from "@/lib/format";

const KINDS = {
  recurring: {
    title: `Terugkerende uitjes, laatste ${CHART_TERMS} termijnen`,
    description: "Een lijn per terugkerend uitje, elke avond een punt op zijn datum.",
    empty: `Geen terugkerende uitjes in ${lastTerms(CHART_TERMS)}.`,
    height: CHART_HEIGHT * 2,
  },
  other: {
    title: `Overige uitjes, laatste ${CHART_TERMS} termijnen`,
    description: "Eenmalige uitjes, elk een punt op zijn datum; meerdaagse uitjes staan bij Trips.",
    empty: `Geen eenmalige uitjes in ${lastTerms(CHART_TERMS)}.`,
    height: CHART_HEIGHT,
  },
} as const;

/**
 * Single-day outings of the last termijnen (`outingNights`), each a point on its date in a linear chart. `recurring`:
 * a line per recurring name; `other`: one line with every other outing, so a one-off doesn't flatten the recurring
 * nights. Shared by Uitgaven and Uitjes; trips are in `TripsCard`. `color` gets the series name, so the page can match
 * its pie (`outingLineColorKey`).
 */
export function OutingNightsCard({
  kind,
  periods,
  series,
  color,
}: {
  kind: keyof typeof KINDS;
  periods: Period[];
  series: OutingNightSeries[];
  color: (name: string) => string;
}) {
  const text = KINDS[kind];
  const shown = series.filter((s) => (s.name === OTHER_OUTINGS) === (kind === "other"));
  return (
    <Card>
      <CardHeader>
        <CardTitle>{text.title}</CardTitle>
        <CardDescription>{shown.length === 0 ? text.empty : text.description}</CardDescription>
      </CardHeader>
      {shown.length > 0 && (
        <CardContent>
          <EventLineChart
            title={text.title}
            height={text.height}
            xDomain={[periods[0].start, periods.at(-1)!.end]}
            xTicks={periods.map((p) => ({ x: p.start, label: dateCompact(p.start) }))}
            pointLabel={dateLong}
            series={shown.map((s) => ({
              key: s.name,
              label: s.name,
              color: color(s.name),
              points: s.nights.map((night) => ({
                key: String(night.outingId),
                x: night.day,
                value: night.total,
                label: night.label,
              })),
            }))}
          />
        </CardContent>
      )}
    </Card>
  );
}
