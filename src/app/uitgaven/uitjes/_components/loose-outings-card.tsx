import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Day } from "@/lib/finance/dates";
import { parseDay } from "@/lib/finance/dates";
import { outingHref } from "@/lib/finance/outing-calendar";
import type { KindedBucket } from "@/lib/finance/outing-overview";
import type { Trip } from "@/lib/finance/outing-trips";
import { date, dayRangeLabel, money, outingLabel } from "@/lib/format";
import Link from "next/link";

/**
 * The termijn's one-off outings and trips (`looseOutings`), highest total first. A trip (`outingTrips`, by id) opens
 * its total per category and a link to the outing; any other row links to its outing.
 */
export function LooseOutingsCard({
  outings,
  trips,
  categories,
  today,
}: {
  outings: KindedBucket[];
  trips: Trip[];
  categories: { id: number; name: string }[];
  today: Day;
}) {
  const tripById = new Map(trips.map((trip) => [trip.outingId, trip]));
  const categoryName = (id: number | null) =>
    id === null ? "Geen categorie" : (categories.find((c) => c.id === id)?.name ?? `#${id}`);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Losse uitjes &amp; trips deze termijn</CardTitle>
        <CardDescription>
          {outings.length === 0
            ? "Geen losse uitjes of trips deze termijn."
            : "Duurste eerst; trips tellen in de termijn van hun begindag. Klik op een trip voor de categorieën."}
        </CardDescription>
      </CardHeader>
      {outings.length > 0 && (
        <CardContent>
          <ul className="divide-y text-sm tabular-nums">
            {outings.map((outing) => {
              const trip = outing.kind === "trip" ? tripById.get(outing.id) : undefined;
              if (!trip) {
                const label = (
                  <>
                    <span className="min-w-0">
                      <span className="font-medium">{outingLabel(outing)}</span>
                      <span className="text-muted-foreground">
                        {" "}
                        · {outing.date === null ? "zonder datum" : date(parseDay(outing.date))}
                      </span>
                    </span>
                    <span className="shrink-0 text-right font-medium">{money(outing.amount)}</span>
                  </>
                );
                return (
                  <li key={outing.id}>
                    {outing.known ? (
                      <Link href={outingHref(outing.id)} className="flex items-baseline justify-between gap-4 py-2 hover:underline">
                        {label}
                      </Link>
                    ) : (
                      <span className="flex items-baseline justify-between gap-4 py-2">{label}</span>
                    )}
                  </li>
                );
              }
              return (
                <li key={outing.id}>
                  <details className="group py-2">
                    <summary className="flex cursor-pointer list-none items-baseline justify-between gap-4">
                      <span className="min-w-0">
                        <span className="text-muted-foreground mr-1 inline-block transition-transform group-open:rotate-90">
                          ›
                        </span>
                        <span className="font-medium">{trip.name}</span>{" "}
                        <span className="bg-muted rounded px-1.5 py-0.5 text-xs font-medium">Trip</span>
                        <span className="text-muted-foreground">
                          {" "}
                          · {dayRangeLabel(trip.start, trip.end, today)} · {trip.days} dagen
                        </span>
                      </span>
                      <span className="shrink-0 text-right font-medium">
                        {money(outing.amount)}
                        <span className="text-muted-foreground block text-xs font-normal">
                          {money(trip.perDay)} per dag
                        </span>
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
              );
            })}
          </ul>
        </CardContent>
      )}
    </Card>
  );
}
