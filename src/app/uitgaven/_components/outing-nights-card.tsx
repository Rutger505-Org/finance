import { EventLineChart } from "@/components/charts";
import { CHART_HEIGHT } from "@/components/charts/parts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CHART_TERMS, type OutingNightSeries } from "@/lib/finance/outing-trend";
import type { Period } from "@/lib/finance/period";
import { dateCompact, dateLong, lastTerms } from "@/lib/format";

const TITLE = `Uitjes, laatste ${CHART_TERMS} termijnen`;

/**
 * Every single-day outing of the last termijnen as its own point on its date (`outingNights`) in one linear chart: a
 * line per recurring name plus one for the rest; shared by Uitgaven and Uitjes. Trips are in `TripsCard`. `color` gets
 * the series name, so the page can match its pie (`outingLineColorKey`).
 */
export function OutingNightsCard({
  periods,
  series,
  color,
}: {
  periods: Period[];
  series: OutingNightSeries[];
  color: (name: string) => string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{TITLE}</CardTitle>
        <CardDescription>
          {periods.length === 0
            ? `Geen uitgaven aan eendaagse uitjes in ${lastTerms(CHART_TERMS)}.`
            : "Een lijn per terugkerend uitje plus de overige, elk uitje een punt op zijn datum; meerdaagse uitjes staan bij Trips."}
        </CardDescription>
      </CardHeader>
      {periods.length > 0 && (
        <CardContent>
          <EventLineChart
            title={TITLE}
            height={CHART_HEIGHT * 2}
            xDomain={[periods[0].start, periods.at(-1)!.end]}
            xTicks={periods.map((p) => ({ x: p.start, label: dateCompact(p.start) }))}
            pointLabel={dateLong}
            series={series.map((s) => ({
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
