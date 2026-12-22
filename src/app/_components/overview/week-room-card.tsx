import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { dayRangeLabel, moneyEuros } from "@/lib/format";
import { parseDay, type Day } from "@/lib/finance/dates";
import { cn } from "@/lib/utils";
import Link from "next/link";

export interface WeekRoom {
  id: number;
  name: string;
  href: string;
  /** Available this week with rollover (`PotWeek.available`). */
  available: number;
}

/** This week's room in the running pots: what is still available per pot this calendar week, and together. */
export function WeekRoomCard({ pots, week, today }: { pots: WeekRoom[]; week: { start: string; end: string } | null; today: Day }) {
  const total = Math.round(pots.reduce((sum, pot) => sum + pot.available * 100, 0)) / 100;
  return (
    <Card>
      <CardHeader>
        <CardDescription>
          Nog deze week in lopende potjes{week && ` (${dayRangeLabel(parseDay(week.start), parseDay(week.end), today)})`}
        </CardDescription>
        <CardTitle className={cn("text-4xl tabular-nums", total < 0 && "text-red-700")}>{moneyEuros(total)}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <ul className="divide-y tabular-nums">
          {pots.map((pot) => (
            <li key={pot.id} className="flex justify-between gap-3 py-1.5">
              <Link href={pot.href} className="truncate hover:underline">
                {pot.name}
              </Link>
              <span className={cn(pot.available < 0 && "text-red-700")}>{moneyEuros(pot.available)}</span>
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground">
          Wat een week over is, schuift door naar de volgende; aan het eind van de termijn vervalt het.{" "}
          <Link href="/potjes" className="underline">
            Potjes
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
