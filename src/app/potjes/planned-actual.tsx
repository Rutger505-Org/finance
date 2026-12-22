import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { parseDay, type Day } from "@/lib/finance/dates";
import type { PotSummaryDto, PotTermDto, PotWeekDto } from "@/lib/finance/schemas";
import { dayRangeLabel, moneyEuros, potKindLabels } from "@/lib/format";
import { cn } from "@/lib/utils";
import Link from "next/link";
import type { ReactNode } from "react";

const signed = (euros: number) => (euros > 0 ? `+${moneyEuros(euros)}` : moneyEuros(euros));
const tone = (euros: number) => cn(euros < 0 && "text-red-700", euros > 0 && "text-green-700");

/** Planned (with top-ups) vs spent per pot in the selected termijn; `href` links a pot (default: its card on the page). */
export function PlannedActualCard({
  pots,
  label,
  title = "Gepland en uitgegeven",
  href = (pot) => `#potje-${pot.id}`,
  footer,
}: {
  pots: PotSummaryDto[];
  label: string;
  title?: string;
  href?: (pot: PotSummaryDto) => string;
  footer?: ReactNode;
}) {
  const sum = (pick: (term: PotTermDto) => number) =>
    Math.round(pots.reduce((total, pot) => total + pick(pot.selected) * 100, 0)) / 100;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          Per potje in {label}: gepland (met bijstortingen), uitgegeven en het verschil. Uitgaven van een uitje tellen
          op de dag van het uitje.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <table className="w-full text-xs sm:text-sm">
          <thead className="text-muted-foreground text-left">
            <tr>
              <th className="py-2 pr-2 font-medium">Potje</th>
              <th className="py-2 pr-2 text-right font-medium">Gepland</th>
              <th className="py-2 pr-2 text-right font-medium">Uitgegeven</th>
              <th className="py-2 text-right font-medium">Verschil</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {pots.map((pot) => (
              <tr key={pot.id} className="border-t">
                <td className="py-2 pr-2">
                  <Link href={href(pot)} className="underline">
                    {pot.name}
                  </Link>
                  <span className="text-muted-foreground block text-xs">{potKindLabels[pot.kind]}</span>
                </td>
                <td className="py-2 pr-2 text-right">{moneyEuros(pot.selected.contributed + pot.selected.toppedUp)}</td>
                <td className="py-2 pr-2 text-right">{moneyEuros(pot.selected.spent)}</td>
                <td className={cn("py-2 text-right font-medium", tone(pot.selected.difference))}>
                  {signed(pot.selected.difference)}
                </td>
              </tr>
            ))}
            <tr className="border-t font-medium">
              <td className="py-2 pr-2">Samen</td>
              <td className="py-2 pr-2 text-right">{moneyEuros(sum((t) => t.contributed + t.toppedUp))}</td>
              <td className="py-2 pr-2 text-right">{moneyEuros(sum((t) => t.spent))}</td>
              <td className={cn("py-2 text-right", tone(sum((t) => t.difference)))}>
                {signed(sum((t) => t.difference))}
              </td>
            </tr>
          </tbody>
        </table>
        {footer}
      </CardContent>
    </Card>
  );
}

/** A running pot's calendar weeks in a termijn: budget, spent, difference and what is available with rollover. */
export function PotWeeks({ weeks, today }: { weeks: PotWeekDto[]; today: Day }) {
  return (
    <table className="w-full text-xs sm:text-sm">
      <thead className="text-muted-foreground text-left">
        <tr>
          <th className="py-1 pr-2 font-medium">Week</th>
          <th className="py-1 pr-2 text-right font-medium">Budget</th>
          <th className="py-1 pr-2 text-right font-medium">Uitgegeven</th>
          <th className="py-1 pr-2 text-right font-medium">Verschil</th>
          <th className="py-1 text-right font-medium">Beschikbaar</th>
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {weeks.map((week) => {
          const start = parseDay(week.start);
          const end = parseDay(week.end);
          const now = start <= today && today <= end;
          return (
            <tr
              key={week.start}
              className={cn("border-t", now && "bg-muted font-medium", start > today && "text-muted-foreground")}
            >
              <td className="py-1 pr-2">
                {dayRangeLabel(start, end, today)}
                {now && <span className="ml-1 text-xs">(nu)</span>}
              </td>
              <td className="py-1 pr-2 text-right">{moneyEuros(week.budget)}</td>
              <td className="py-1 pr-2 text-right">{moneyEuros(week.spent)}</td>
              <td className={cn("py-1 pr-2 text-right", tone(week.difference))}>{signed(week.difference)}</td>
              <td className={cn("py-1 text-right", week.available < 0 && "text-red-700")}>
                {moneyEuros(week.available)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** The week of `today` among `weeks`, if any. */
export const weekOf = (weeks: PotWeekDto[], today: Day): PotWeekDto | undefined =>
  weeks.find((week) => parseDay(week.start) <= today && today <= parseDay(week.end));
