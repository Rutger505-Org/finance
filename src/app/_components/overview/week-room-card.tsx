import { Card, CardContent } from "@/components/ui/card";
import { Tooltip, TooltipRows } from "@/components/ui/tooltip";
import { parseDay, type Day } from "@/lib/finance/dates";
import { dayRangeLabel, money, moneyEuros } from "@/lib/format";
import { cn } from "@/lib/utils";
import Link from "next/link";

export interface WeekRoom {
  id: number;
  name: string;
  href: string;
  color: string;
  /** This calendar week, with rollover (`PotWeek`). */
  week: { budget: number; spent: number; available: number };
  /** Number of the week in the termijn (1-based) and how many there are. */
  weekNumber: number;
  weeks: number;
  /** Current termijn: budget, spent, still in the pot. */
  planned: number;
  spent: number;
  left: number;
  /** What the schedule says should be spent by today (`potSchedule`). */
  scheduled: number;
}

const total = (values: number[]) => Math.round(values.reduce((sum, value) => sum + value * 100, 0)) / 100;

/**
 * Hero: what's still free in the running pots this week and this termijn, per pot with its termijn bar and the
 * schedule marker (where an even spread would be today), and what's over: free without a pot. Hover on a pot: how this week's room is built. Without
 * running pots it says how to get one instead of disappearing.
 */
export function WeekRoomCard({ pots, week, share, over, today }: { pots: WeekRoom[]; week: { start: string; end: string } | null; share: number; over: number | null; today: Day }) {
  if (pots.length === 0) return <NoRunningPots over={over} />;
  const weekTotal = total(pots.map((pot) => pot.week.available));
  const termTotal = total(pots.map((pot) => pot.left));
  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="flex flex-wrap gap-x-8 gap-y-2">
          <div>
            <p className="text-muted-foreground text-sm">
              Nog deze week{week && ` · ${dayRangeLabel(parseDay(week.start), parseDay(week.end), today)}`}
            </p>
            <p className={cn("text-4xl font-semibold tabular-nums", weekTotal < 0 && "text-red-400")}>{moneyEuros(weekTotal)}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-sm">Nog deze termijn</p>
            <p className={cn("text-muted-foreground text-4xl font-semibold tabular-nums", termTotal < 0 && "text-red-400")}>{moneyEuros(termTotal)}</p>
          </div>
          <Over amount={over} />
        </div>
        <ul className="space-y-1 text-sm tabular-nums">
          {pots.map((pot) => {
            const carried = Math.round((pot.week.available - pot.week.budget + pot.week.spent) * 100) / 100;
            return (
              <li key={pot.id}>
                <Tooltip
                  side="bottom"
                  className="block"
                  content={
                    <>
                      <span className="block font-medium">
                        {pot.name} · week {pot.weekNumber} van {pot.weeks}
                      </span>
                      <TooltipRows
                        rows={[
                          { label: "Budget deze week", value: moneyEuros(pot.week.budget) },
                          ...(carried !== 0
                            ? [{ label: carried > 0 ? "Over uit vorige weken" : "Tekort uit vorige weken", value: `${carried > 0 ? "+" : "−"} ${moneyEuros(Math.abs(carried))}` }]
                            : []),
                          { label: "Uitgegeven deze week", value: `− ${moneyEuros(pot.week.spent)}` },
                          { label: "Termijn: uitgegeven / schema", value: `${moneyEuros(pot.spent)} / ${moneyEuros(pot.scheduled)}` },
                        ]}
                      />
                    </>
                  }
                >
                  <Link href={pot.href} className="hover:bg-muted/50 -mx-2 block space-y-1.5 rounded-md px-2 py-2 transition-colors">
                    <span className="flex justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="size-2 shrink-0 rounded-sm" style={{ background: pot.color }} />
                        <span className="truncate">{pot.name}</span>
                      </span>
                      <span>
                        <span className={cn("font-semibold", pot.week.available < 0 && "text-red-400")}>{moneyEuros(pot.week.available)}</span>{" "}
                        <span className="text-muted-foreground">deze week · {moneyEuros(pot.left)} termijn</span>
                      </span>
                    </span>
                    <span className="bg-muted relative block h-1.5 rounded-full">
                      <span
                        className="block h-full rounded-full"
                        style={{ width: `${Math.min(100, pot.planned > 0 ? (pot.spent / pot.planned) * 100 : 0)}%`, background: pot.color }}
                      />
                      <span className="bg-foreground absolute -top-[3px] h-3 w-0.5" style={{ left: `${share * 100}%` }} />
                    </span>
                  </Link>
                </Tooltip>
              </li>
            );
          })}
        </ul>
        <p className="text-muted-foreground text-xs">
          Streep = waar je volgens schema zou zitten. Wat een week over is schuift door; aan het eind van de termijn gaat
          het naar Over.
        </p>
      </CardContent>
    </Card>
  );
}

/** Money on the current account without a destination (`Overview.current.leftover`), cents; null without a balance. */
function Over({ amount }: { amount: number | null }) {
  if (amount === null) return null;
  return (
    <div>
      <p className="text-muted-foreground text-sm">{amount < 0 ? "Tekort op lopend" : "Over, zonder potje"}</p>
      <p className={cn("text-muted-foreground text-4xl font-semibold tabular-nums", amount < 0 && "text-red-400")}>{money(Math.abs(amount))}</p>
    </div>
  );
}

function NoRunningPots({ over }: { over: number | null }) {
  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <div className="flex flex-wrap gap-x-8 gap-y-2">
          <div>
            <p className="text-muted-foreground text-sm">Nog deze week</p>
            <p className="text-muted-foreground text-4xl font-semibold tabular-nums">–</p>
          </div>
          <Over amount={over} />
        </div>
        <p className="text-muted-foreground text-sm">
          Nog geen lopende potjes. Een lopend potje (zoals boodschappen of uitgaan) krijgt een budget per termijn van je
          lopende rekening, verdeeld over de weken; hier zie je dan wat er deze week nog vrij is.
        </p>
        <Link href="/potjes?nieuw#potje-toevoegen" className="text-sm underline">
          Lopend potje toevoegen
        </Link>
      </CardContent>
    </Card>
  );
}
