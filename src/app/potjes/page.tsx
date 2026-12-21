import { MultiLineChart, PieChart } from "@/components/charts";
import { CashMarker } from "@/app/_components/cash-marker";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { assignColors } from "@/lib/colors";
import { isoDay, parseDay, type Day } from "@/lib/finance/dates";
import { periodAt, periodHref } from "@/lib/finance/period";
import type { PotSummaryDto, ScenarioDto } from "@/lib/finance/schemas";
import { date, dateCompact, moneyEuros, periodLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import { amountsHint } from "@/lib/amount-timeline";
import Link from "next/link";
import { NewPot, PotCard } from "./pot-card";
import { BufferWithdrawals } from "./withdrawals";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Potjes" };

const RECENT = 5;
const cents = (euros: number) => Math.round(euros * 100);
const fullDate = (iso: string) => `${date(parseDay(iso))} ${iso.slice(0, 4)}`;

/** Why a pot gets nothing now, or null when it contributes. */
function pausedReason(pot: PotSummaryDto, real: ScenarioDto | undefined, today: string): string | null {
  if (!pot.active) return "gepauzeerd";
  if (pot.scenarioIds && real && !pot.scenarioIds.includes(real.id)) return "niet in deze situatie";
  if (pot.from > today) return `start ${fullDate(pot.from)}`;
  if (pot.until && pot.until < today) return `gestopt na ${fullDate(pot.until)}`;
  return null;
}

/** Contributed minus spent, in words. */
function difference(balance: number): string {
  if (balance > 0) return `${moneyEuros(balance)} meer op het potje dan uitgegeven`;
  if (balance < 0) return `${moneyEuros(-balance)} te veel uitgegeven`;
  return "Precies uitgegeven wat erop kwam";
}

export default function PotsPage() {
  const todayDay = getToday();
  const today = isoDay(todayDay);
  const { pots, buffer } = repository.potsSummary(todayDay);
  const scenarios = repository.listScenarios();
  const real = scenarios.find((s) => s.real);
  const withdrawals = repository.listBufferWithdrawals();
  const cycle = repository.periodCycle();
  const current = periodAt(cycle, todayDay);
  const spendingHref = (day: Day) => periodHref("/uitgaven", periodAt(cycle, day), current);
  const positive = pots.filter((pot) => pot.balance > 0);
  // One color per pot, the same in the pie on every visit (by pot order, not by balance).
  const potColors = assignColors(pots.map((pot) => String(pot.id)));
  const charted = pots
    .map((pot) => {
      const terms = pot.perTerm.map((term) => ({
        start: parseDay(term.start),
        end: parseDay(term.end),
        contributed: cents(term.contributed),
        spent: cents(term.spent),
      }));
      let contributed = 0;
      let spent = 0;
      const cumulative = terms.map((term) => ({
        contributed: (contributed += term.contributed),
        spent: (spent += term.spent),
      }));
      return { pot, terms, cumulative };
    })
    .filter(({ terms }) => terms.length > 0);
  // Charts stay in place (charts before tables) even before the first pot term has started.
  const firstStart = pots.map((pot) => pot.from).sort()[0];
  const noChartData = firstStart
    ? `Nog geen gegevens: de potjes tellen mee vanaf ${fullDate(firstStart)}.`
    : "Nog geen gegevens.";

  return (
    <>
      <h1 className="text-2xl font-semibold">Potjes</h1>

      {pots.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Verdeling</CardTitle>
            <CardDescription>Saldo per potje, alleen potjes met een positief saldo.</CardDescription>
          </CardHeader>
          <CardContent>
            {positive.length > 0 ? (
              <PieChart
                title="Saldo per potje"
                slices={positive.map((pot) => ({
                  key: String(pot.id),
                  label: pot.name,
                  value: cents(pot.balance),
                  color: potColors.get(String(pot.id)),
                }))}
              />
            ) : (
              <p className="text-muted-foreground text-sm">{noChartData}</p>
            )}
          </CardContent>
        </Card>
      )}

      {pots.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Opgeteld per termijn</CardTitle>
            <CardDescription>Per potje: ingelegd en uitgegeven, opgeteld over de termijnen.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {charted.length === 0 && <p className="text-muted-foreground text-sm">{noChartData}</p>}
            {charted.map(({ pot, terms, cumulative }) => (
              <div key={pot.id}>
                <p className="mb-2 text-sm font-medium">{pot.name}</p>
                <MultiLineChart
                  title={`${pot.name}: ingelegd en uitgegeven opgeteld per termijn`}
                  series={[
                    {
                      key: "contributed",
                      label: "Ingelegd",
                      points: cumulative.map((c, i) => ({ key: String(i), x: i, value: c.contributed })),
                    },
                    {
                      key: "spent",
                      label: "Uitgegeven",
                      points: cumulative.map((c, i) => ({ key: String(i), x: i, value: c.spent })),
                    },
                  ]}
                  xDomain={terms.length > 1 ? [0, terms.length - 1] : undefined}
                  xLabel={(i) => dateCompact(terms[i].start)}
                  pointLabel={(i) => periodLabel(terms[i], todayDay)}
                />
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Bufferrekening</CardTitle>
          <CardDescription>
            Echte rekening voor onregelmatige aankopen, verdeeld over potjes die
            alleen hier bestaan. Een aankoop uit een potje betaal je van de
            lopende rekening; daarna boek je het terug van de buffer.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-1 text-sm tabular-nums">
          <p className="flex justify-between">
            <span>
              {buffer.balance
                ? `Checkpoint ${fullDate(buffer.balance.date)}${buffer.balance.time ? ` ${buffer.balance.time}` : ""}`
                : "Nog geen checkpoint (bij Saldo)"}
            </span>
            <span>{buffer.balance && moneyEuros(buffer.balance.amount)}</span>
          </p>
          {buffer.expected !== null && (
            <p className="flex justify-between">
              <span>Verwacht saldo vandaag</span>
              <span>{moneyEuros(buffer.expected)}</span>
            </p>
          )}
          <p className="flex justify-between">
            <span>Potjes samen</span>
            <span className={cn(buffer.pots < 0 && "text-red-700")}>{moneyEuros(buffer.pots)}</span>
          </p>
          <p className="flex justify-between">
            <span>Per termijn naar de buffer</span>
            <span>{moneyEuros(buffer.perTerm)}</span>
          </p>
          <p className="flex justify-between border-t pt-1 text-base font-medium">
            <span>Nog over te boeken naar lopende rekening</span>
            <span className={cn(buffer.toWithdraw < 0 && "text-red-700")}>{moneyEuros(buffer.toWithdraw)}</span>
          </p>
          {buffer.toWithdraw < 0 && (
            <p className="text-muted-foreground text-xs">
              Negatief: er is meer teruggeboekt dan er uit potjes is uitgegeven.
            </p>
          )}
          <BufferWithdrawals transfers={withdrawals} today={today} />
        </CardContent>
      </Card>

      {pots.map((pot) => {
        const paused = pausedReason(pot, real, today);
        const amountHint = amountsHint(pot.amounts, todayDay);
        const recent = repository.listSpendings({ potId: pot.id }).slice(0, RECENT);
        return (
          <PotCard
            key={pot.id}
            pot={pot}
            scenarios={scenarios}
            today={today}
            title={
              <>
                {pot.name}
                {paused && (
                  <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-normal text-amber-800">
                    {paused}
                  </span>
                )}
              </>
            }
          >
            <div className="space-y-1 text-sm tabular-nums">
              {pot.note && <p className="text-muted-foreground">{pot.note}</p>}
              <p className="flex justify-between text-base font-medium">
                <span>Saldo</span>
                <span className={cn(pot.balance < 0 && "text-red-700")}>{moneyEuros(pot.balance)}</span>
              </p>
              <p className="flex justify-between">
                <span>Per termijn</span>
                <span className="text-right">
                  {moneyEuros(pot.amountPerTerm)}
                  {amountHint && <span className="text-muted-foreground block text-xs">{amountHint}</span>}
                </span>
              </p>
              <p className="flex justify-between">
                <span>Ingelegd sinds {fullDate(pot.from)}</span>
                <span>{moneyEuros(pot.contributed)}</span>
              </p>
              <p className="flex justify-between">
                <span>Uitgegeven</span>
                <span>{moneyEuros(pot.spent)}</span>
              </p>
              <p className={cn("text-muted-foreground", pot.balance < 0 && "text-red-700")}>
                {difference(pot.balance)}
              </p>
              {pot.averageSpentPerTerm !== null && (
                <p className="flex justify-between">
                  <span>
                    Gemiddeld uitgegeven per termijn ({pot.perTerm.length}{" "}
                    {pot.perTerm.length === 1 ? "termijn" : "termijnen"})
                  </span>
                  <span
                    className={cn(pot.averageSpentPerTerm > pot.amountPerTerm && "text-red-700")}
                    title={`Inleg ${moneyEuros(pot.amountPerTerm)} per termijn`}
                  >
                    {moneyEuros(pot.averageSpentPerTerm)} van {moneyEuros(pot.amountPerTerm)}
                  </span>
                </p>
              )}
            </div>

            <div className="space-y-1 border-t pt-3">
              <p className="text-sm font-medium">Laatste uitgaven</p>
              {recent.length === 0 ? (
                <p className="text-muted-foreground text-sm">Nog geen.</p>
              ) : (
                <ul className="space-y-1 text-sm tabular-nums">
                  {recent.map((spending) => (
                    <li key={spending.id} className="flex items-center gap-2">
                      <Link
                        href={spendingHref(parseDay(spending.date))}
                        className="text-muted-foreground w-24 shrink-0 underline"
                      >
                        {fullDate(spending.date)}
                      </Link>
                      <span className="min-w-0 flex-1 truncate">{spending.description}</span>
                      {spending.cash && <CashMarker />}
                      <span className={cn(spending.amount < 0 && "text-green-700")}>
                        {moneyEuros(spending.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

          </PotCard>
        );
      })}

      <NewPot scenarios={scenarios} today={today} />
    </>
  );
}
