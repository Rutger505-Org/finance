import { TrendLines, TrendTermChart, TrendWeekChart } from "@/app/_components/trend";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Day } from "@/lib/finance/dates";
import type { TrendsDto } from "@/lib/finance/schemas";
import Link from "next/link";

/**
 * Like with like in total: the termijn (and this week) against earlier ones at the same point, for everything as
 * Uitgaven counts it and for the day-to-day part without saving pots. Savings accounts never count as spending.
 */
export function TrendCard({ trends, isCurrent, today, potsHref }: { trends: TrendsDto; isCurrent: boolean; today: Day; potsHref: string }) {
  const { total, daily } = trends;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Vergeleken met eerder</CardTitle>
        <CardDescription>
          Gaat het beter dan eerder? Elke termijn tegenover eerdere termijnen op dezelfde dag van de termijn, de week
          tegenover eerdere weken tot dezelfde dag. Dagelijks = zonder spaarpotjes (geplande grote aankopen); spaargeld
          telt nooit mee.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="mb-1 text-sm font-semibold">Dagelijks</p>
            <TrendLines trend={daily} isCurrent={isCurrent} />
          </div>
          <div>
            <p className="mb-1 text-sm font-semibold">Alles</p>
            <TrendLines trend={total} isCurrent={isCurrent} />
          </div>
        </div>
        {total.term.earlier.length > 0 && (
          <TrendTermChart
            title="Uitgegeven per termijn (de gekozen tot nu)"
            series={[
              { key: "daily", label: "Dagelijks", trend: daily },
              { key: "total", label: "Alles", trend: total },
            ]}
            today={today}
          />
        )}
        {isCurrent && daily.week.earlier.length > 0 && (
          <TrendWeekChart title="Dagelijks uitgegeven per week" trend={daily} today={today} />
        )}
        <Link href={potsHref} className="inline-block text-sm underline">
          Per potje bij Potjes
        </Link>
      </CardContent>
    </Card>
  );
}
