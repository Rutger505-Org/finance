import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { RecurringRow } from "@/lib/finance/outing-overview";
import { CHART_TERMS, trendHref } from "@/lib/finance/outing-trend";
import { lastTerms, money } from "@/lib/format";
import Link from "next/link";
import { ChangeLabel } from "../../_components/change-label";

/**
 * Recurring outings of the last termijnen (`recurringRows`): nights and cost per night in the selected termijn, and
 * the trend of that cost per night against the termijnen before. Dots match the chart (`color` per name).
 */
export function RecurringTable({ rows, color }: { rows: RecurringRow[]; color: (name: string) => string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Terugkerende uitjes</CardTitle>
        <CardDescription>
          {rows.length === 0
            ? `Geen terugkerende uitjes in ${lastTerms(CHART_TERMS)}.`
            : `Keer en kosten per avond deze termijn; de trend vergelijkt de kosten per avond met de ${CHART_TERMS - 1} termijnen ervoor, dus vaker gaan telt niet als duurder.`}
        </CardDescription>
      </CardHeader>
      {rows.length > 0 && (
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-muted-foreground text-left text-xs">
              <tr className="border-b">
                <th className="py-1.5 font-medium">Uitje</th>
                <th className="py-1.5 text-right font-medium">Keer</th>
                <th className="py-1.5 text-right font-medium">Gem. per avond</th>
                <th className="py-1.5 text-right font-medium">Trend</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((row) => (
                <tr key={row.name}>
                  <td className="py-1.5 pr-4">
                    <Link href={trendHref(row.name)} className="flex min-w-0 items-center gap-2 hover:underline">
                      <span className="size-3 shrink-0 rounded-sm" style={{ backgroundColor: color(row.name) }} />
                      <span className="truncate">{row.name}</span>
                    </Link>
                  </td>
                  <td className="py-1.5 pl-4 text-right">{row.nights}</td>
                  <td className="py-1.5 pl-4 text-right font-medium">
                    {row.average === null ? <span className="text-muted-foreground">–</span> : money(row.average)}
                  </td>
                  <td className="py-1.5 pl-4 text-right whitespace-nowrap">
                    <ChangeLabel change={row.change} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      )}
    </Card>
  );
}
