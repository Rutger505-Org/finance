import { PeriodNav } from "@/app/_components/period-nav";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toYMD, type Day } from "@/lib/finance/dates";
import { weekday, weekdayNames } from "@/lib/finance/insights";
import { outingCalendar, outingHref, type CalendarChip, type CalendarOuting } from "@/lib/finance/outing-calendar";
import type { Period } from "@/lib/finance/period";
import type { Cycle } from "@/lib/finance/schemas";
import { dateLong, dateRange, money, moneyRounded, periodLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import Link from "next/link";

/**
 * Background per heat level (0 = none): light to vivid green. Translucent so the text stays readable; capped lower in
 * dark mode, where a bright fill would drown the light text.
 */
const heatClass = [
  "",
  "bg-green-400/20",
  "bg-green-400/40",
  "bg-green-500/60 dark:bg-green-500/45",
  "bg-green-500/85 dark:bg-green-500/60",
];

/** A termijn of outings as a Mon–Sun grid with day totals, tinted by amount. */
export function OutingCalendar({
  cycle,
  period,
  current,
  today,
  outings,
}: {
  cycle: Cycle | undefined;
  period: Period;
  current: Period;
  today: Day;
  outings: CalendarOuting[];
}) {
  const calendar = outingCalendar(period, outings);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0">
        <div className="space-y-1">
          <CardTitle className="first-letter:uppercase">{periodLabel(period, today)}</CardTitle>
          <CardDescription className="tabular-nums">
            {calendar.count === 0
              ? "Geen uitjes deze termijn"
              : `${calendar.count} ${calendar.count === 1 ? "uitje" : "uitjes"} · ${money(calendar.total)}`}
          </CardDescription>
        </div>
        <PeriodNav path="/uitgaven/uitjes" cycle={cycle} period={period} current={current} />
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <div className="text-muted-foreground grid grid-cols-7 gap-1 text-center text-xs">
            {weekdayNames.map((name) => (
              <div key={name} title={name}>
                {name.slice(0, 2)}
              </div>
            ))}
          </div>
          {calendar.weeks.map((week) => (
            <div key={week.start} className="grid grid-cols-7 gap-1">
              {week.days.map((cell) => (
                <div
                  key={cell.day}
                  className={cn(
                    "min-h-16 min-w-0 space-y-1 rounded-md border p-1 sm:min-h-24",
                    !cell.inPeriod && "bg-muted/40",
                    heatClass[cell.heat],
                  )}
                  title={cell.total !== 0 ? `${dateLong(cell.day)}: ${money(cell.total)}` : undefined}
                >
                  <div
                    className={cn(
                      "flex size-5 items-center justify-center rounded-full text-xs tabular-nums",
                      !cell.inPeriod && "text-muted-foreground",
                      cell.day === today && "bg-primary text-primary-foreground font-semibold",
                    )}
                    aria-current={cell.day === today ? "date" : undefined}
                  >
                    {toYMD(cell.day).day}
                  </div>
                  {cell.outings.map((chip) => (
                    <OutingChip key={chip.id} chip={chip} day={cell.day} inPeriod={cell.inPeriod} />
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>

        {calendar.undated.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-medium">Zonder datum</h3>
            <ul className="flex flex-wrap gap-2 text-sm">
              {calendar.undated.map((outing) => (
                <li key={outing.id}>
                  <Link href={outingHref(outing.id)} className="bg-muted hover:bg-muted/70 block rounded px-2 py-1">
                    {outing.name} <span className="font-medium tabular-nums">{money(outing.total)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}


/**
 * Half the space between two day cells (padding, border, half the gap): a multi-day chip reaches that far into it on
 * each side that continues, so the neighbouring chips meet as one bar. Never across a week row.
 */
const reachLeft = "-ml-[calc(0.375rem+1px)]";
const reachRight = "-mr-[calc(0.375rem+1px)]";

/** One outing on one day; a multi-day one shows that day's amount, its name on the first day and each new week row. */
function OutingChip({ chip, day, inPeriod }: { chip: CalendarChip; day: Day; inPeriod: boolean }) {
  const multi = chip.end > chip.start;
  const startsHere = day === chip.start;
  const endsHere = day === chip.end;
  const continuesLeft = multi && !startsHere && weekday(day) !== 0;
  const continuesRight = multi && !endsHere && weekday(day) !== 6;
  const showName = !multi || startsHere || weekday(day) === 0;
  const label = multi
    ? `${chip.name} (${dateRange(chip.start, chip.end)}): ${money(chip.amount)} deze dag · totaal ${money(chip.total)}`
    : `${chip.name}: ${money(chip.amount)}`;
  const quiet = multi && chip.amount === 0;

  return (
    <Link
      href={outingHref(chip.id)}
      title={label}
      aria-label={label}
      className={cn(
        "flex min-w-0 items-baseline justify-between gap-1 border px-1 py-0.5 text-[11px] leading-tight",
        multi ? "relative border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25" : "bg-background/80 hover:bg-muted rounded",
        multi && (startsHere ? "rounded-l" : "rounded-l-none"),
        multi && (endsHere ? "rounded-r" : "rounded-r-none"),
        continuesLeft && cn(reachLeft, "border-l-0"),
        continuesRight && cn(reachRight, "border-r-0"),
        !inPeriod && "opacity-70",
      )}
    >
      <span className="hidden truncate sm:inline">
        {showName ? chip.name : <span className="text-muted-foreground" aria-hidden>⋯</span>}
      </span>
      <span className={cn("shrink-0 font-medium tabular-nums sm:hidden", quiet && "text-muted-foreground font-normal")}>
        {quiet ? "–" : moneyRounded(chip.amount)}
      </span>
      <span
        className={cn("hidden shrink-0 font-medium tabular-nums sm:inline", quiet && "text-muted-foreground font-normal")}
      >
        {quiet ? "–" : money(chip.amount)}
      </span>
    </Link>
  );
}
