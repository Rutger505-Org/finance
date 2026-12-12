import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Day } from "@/lib/finance/dates";
import { outingHref } from "@/lib/finance/outing-calendar";
import type { Trip } from "@/lib/finance/outing-trips";
import { dayRangeLabel, money } from "@/lib/format";
import Link from "next/link";

/**
 * Every multi-day outing (`outingTrips`), newest first: dates, net total and cost per day; a row opens its total per
 * category. Shared by Uitgaven and Uitjes, under the outing charts.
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
        <CardTitle>Trips</CardTitle>
        <CardDescription>
          {trips.length === 0
            ? "Nog geen meerdaagse uitjes."
            : "Alle meerdaagse uitjes, nieuwste eerst: netto kosten en per dag (dagen inclusief); zonder uitgesloten categorieën. Klik voor de categorieën."}
        </CardDescription>
      </CardHeader>
      {trips.length > 0 && (
        <CardContent>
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
