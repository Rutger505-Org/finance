import { parseDay, type Day } from "@/lib/finance/dates";
import type { PotWeekDto } from "@/lib/finance/schemas";
import { dayRangeLabel, moneyEuros } from "@/lib/format";
import { cn } from "@/lib/utils";

const signed = (euros: number) => (euros > 0 ? `+${moneyEuros(euros)}` : moneyEuros(euros));
const tone = (euros: number) => cn(euros < 0 && "text-red-400", euros > 0 && "text-green-400");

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
              className={cn("hover:bg-muted/50 border-t transition-colors", now && "bg-muted font-medium", start > today && "text-muted-foreground")}
            >
              <td className="py-1 pr-2">
                {dayRangeLabel(start, end, today)}
                {now && <span className="ml-1 text-xs">(nu)</span>}
              </td>
              <td className="py-1 pr-2 text-right">{moneyEuros(week.budget)}</td>
              <td className="py-1 pr-2 text-right">{moneyEuros(week.spent)}</td>
              <td className={cn("py-1 pr-2 text-right", tone(week.difference))}>{signed(week.difference)}</td>
              <td className={cn("py-1 text-right", week.available < 0 && "text-red-400")}>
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
