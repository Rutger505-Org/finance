import { DotChart } from "@/components/charts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CHART_TERMS, type OutingNightSeries } from "@/lib/finance/outing-trend";
import type { Period } from "@/lib/finance/period";
import { dateCompact, dateLong, lastTerms } from "@/lib/format";

const TITLE = `Uitjes, laatste ${CHART_TERMS} termijnen`;

/**
 * Every outing of the last termijnen as its own dot on its date (`outingNights`), a colour per recurring name; shared
 * by Uitgaven and Uitjes. `color` gets the series name, so the page can match its pie (`outingLineColorKey`).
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
            ? `Geen uitgaven aan uitjes in ${lastTerms(CHART_TERMS)}.`
            : "Elk uitje als eigen punt op zijn datum, kleur per terugkerend uitje; logaritmische schaal."}
        </CardDescription>
      </CardHeader>
      {periods.length > 0 && (
        <CardContent>
          <DotChart
            title={TITLE}
            logScale
            xDomain={[periods[0].start, periods.at(-1)!.end]}
            xTicks={periods.map((p) => ({
              x: p.start,
              label: dateCompact(p.start),
            }))}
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
