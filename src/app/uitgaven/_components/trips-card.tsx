import { EventLineChart } from "@/components/charts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Day } from "@/lib/finance/dates";
import { outingHref } from "@/lib/finance/outing-calendar";
import type { Trip } from "@/lib/finance/outing-trips";
import { paletteColor } from "@/lib/colors";
import { dateCompact, dateLong, dayRangeLabel, money } from "@/lib/format";
import Link from "next/link";

const TITLE = "Trips";

/**
 * Every multi-day outing (`outingTrips`, not limited to termijnen): a linear chart with a point per trip on its start
 * day (net total; tooltip with name, dates and cost per day), then the list, newest first, where a row opens its total
 * per category. Shared by Uitgaven and Uitjes, under the outing chart.
 */
export function TripsCard({
  trips,
  categories,
  today,
}: {
  trips: Trip[];
  categories: { id: number; name: string }[];
  today: Day;
}) {
  const categoryName = (id: number | null) =>
    id === null ? "Geen categorie" : (categories.find((c) => c.id === id)?.name ?? `#${id}`);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{TITLE}</CardTitle>
        <CardDescription>
          {trips.length === 0
            ? "Nog geen meerdaagse uitjes."
            : "Alle meerdaagse uitjes, elke trip een punt op zijn begindag met de netto kosten; daaronder de lijst, nieuwste eerst, met kosten per dag (dagen inclusief). Zonder uitgesloten categorieën. Klik voor de categorieën."}
        </CardDescription>
      </CardHeader>
      {trips.length > 0 && (
        <CardContent className="space-y-4">
          <EventLineChart
            title={TITLE}
            xDomain={[trips.at(-1)!.start, trips[0].start]}
            xTicks={trips.map((trip) => ({ x: trip.start, label: dateCompact(trip.start) }))}
            pointLabel={dateLong}
            series={[
              {
                key: "trips",
                label: "Trips",
                color: paletteColor(0),
                points: trips.map((trip) => ({
                  key: String(trip.outingId),
                  x: trip.start,
                  value: trip.total,
                  label: `${trip.name} · ${dayRangeLabel(trip.start, trip.end, today)} (${trip.days} dagen) · ${money(trip.perDay)} per dag`,
                })),
              },
            ]}
          />
          <ul className="divide-y text-sm tabular-nums">
            {trips.map((trip) => (
              <li key={trip.outingId}>
                <details className="group py-2">
                  <summary className="flex cursor-pointer list-none items-baseline justify-between gap-4">
                    <span className="min-w-0">
                      <span className="text-muted-foreground mr-1 inline-block transition-transform group-open:rotate-90">
                        ›
                      </span>
                      <span className="font-medium">{trip.name}</span>
                      <span className="text-muted-foreground">
                        {" "}
                        · {dayRangeLabel(trip.start, trip.end, today)} · {trip.days} dagen
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      {money(trip.total)}
                      <span className="text-muted-foreground block text-xs">{money(trip.perDay)} per dag</span>
                    </span>
                  </summary>
                  <div className="mt-2 space-y-2 pl-4">
                    {trip.categories.length === 0 ? (
                      <p className="text-muted-foreground text-xs">Geen uitgaven.</p>
                    ) : (
                      <ul className="text-muted-foreground space-y-0.5 text-xs">
                        {trip.categories.map((c) => (
                          <li key={c.categoryId ?? "geen"} className="flex justify-between gap-4">
                            <span className="truncate">{categoryName(c.categoryId)}</span>
                            <span>{money(c.total)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <Link href={outingHref(trip.outingId)} className="text-xs underline">
                      Naar het uitje
                    </Link>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </CardContent>
      )}
    </Card>
  );
}
