import { EventLineChart } from "@/components/charts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CHART_TERMS, type OutingNightSeries } from "@/lib/finance/outing-trend";
import type { Period } from "@/lib/finance/period";
import { dateCompact, dateLong, lastTerms } from "@/lib/format";

const TITLE = `Uitjes, laatste ${CHART_TERMS} termijnen`;
/** Svg height of each small chart. */
const SMALL_HEIGHT = 180;

/**
 * Every single-day outing of the last termijnen as its own point on its date (`outingNights`): a small chart per
 * recurring name plus one for the rest, each with its own y axis over the same termijnen; shared by Uitgaven and
 * Uitjes. `color` gets the series name, so the page can match its pie (`outingLineColorKey`). Container queries, so
 * the grid fits a half-width card too.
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
  const xDomain: [number, number] | null = periods.length > 0 ? [periods[0].start, periods.at(-1)!.end] : null;
  const xTicks = periods.map((p) => ({ x: p.start, label: dateCompact(p.start) }));
  return (
    <Card>
      <CardHeader>
        <CardTitle>{TITLE}</CardTitle>
        <CardDescription>
          {xDomain === null
            ? `Geen uitgaven aan eendaagse uitjes in ${lastTerms(CHART_TERMS)}.`
            : "Per terugkerend uitje plus de overige een eigen grafiek met eigen schaal, elk uitje een punt op zijn datum; meerdaagse uitjes staan bij Trips."}
        </CardDescription>
      </CardHeader>
      {xDomain !== null && (
        <CardContent className="@container">
          <div className="grid gap-6 @md:grid-cols-2 @3xl:grid-cols-3">
            {series.map((s) => (
              <section key={s.name} className="min-w-0 space-y-1">
                <h3 className="flex items-center gap-2 truncate text-sm font-medium">
                  <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color(s.name) }} />
                  {s.name}
                </h3>
                <EventLineChart
                  title={`${TITLE}: ${s.name}`}
                  height={SMALL_HEIGHT}
                  legend={false}
                  xDomain={xDomain}
                  xTicks={xTicks}
                  pointLabel={dateLong}
                  series={[
                    {
                      key: s.name,
                      label: s.name,
                      color: color(s.name),
                      points: s.nights.map((night) => ({
                        key: String(night.outingId),
                        x: night.day,
                        value: night.total,
                        label: night.label,
                      })),
                    },
                  ]}
                />
              </section>
            ))}
          </div>
        </CardContent>
      )}
    </Card>
  );
}
