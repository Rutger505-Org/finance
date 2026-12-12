import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { KindTotal } from "@/lib/finance/outing-overview";
import type { OutingKind } from "@/lib/finance/outing-trend";
import { money } from "@/lib/format";
import Link from "next/link";
import { ChangeLabel } from "./change-label";

const LABELS: Record<OutingKind, string> = { recurring: "Terugkerend", oneOff: "Eenmalig", trip: "Trips" };

/**
 * The termijn's outing spending per kind (`outingKindTotals`), each with its change against the termijn before; links
 * to Uitjes (`href`, same termijn) for the details.
 */
export function OutingKindsCard({ totals, href }: { totals: KindTotal[]; href: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <Link href={href} className="hover:underline">
            Uitjes deze termijn ›
          </Link>
        </CardTitle>
        <CardDescription>
          Per soort uitje, met het verschil met de termijn ervoor; trips tellen in de termijn van hun begindag.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid gap-4 tabular-nums sm:grid-cols-3">
          {totals.map((t) => (
            <Link key={t.kind} href={href} className="hover:bg-muted/50 -m-2 block rounded-md p-2">
              <span className="text-muted-foreground block text-sm">
                {LABELS[t.kind]} ({t.count})
              </span>
              <span className="block text-2xl font-semibold">{money(t.total)}</span>
              <span className="block text-sm">
                <ChangeLabel change={t.change} />
                <span className="text-muted-foreground"> t.o.v. vorige termijn</span>
              </span>
            </Link>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
