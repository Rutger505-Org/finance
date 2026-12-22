import { MultiLineChart, PieChart } from "@/components/charts";
import { TermijnHeader } from "@/components/pickers";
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
import { periodAt, periodHref, selectedPeriod, shiftPeriod, TERMIJN_PARAM, type Period } from "@/lib/finance/period";
import type { Cycle, PotSummaryDto, ScenarioDto, SpendingDto } from "@/lib/finance/schemas";
import { countingDate, outingDates } from "@/lib/finance/spending";
import { date, dateCompact, moneyEuros, periodLabel, potKindLabels } from "@/lib/format";
import { EDIT_PARAM, param, type SearchParams } from "@/lib/url";
import { cn } from "@/lib/utils";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import { amountsHint, currentAmount } from "@/lib/amount-timeline";
import { potHref, spendingHref as spendingDetailHref } from "@/lib/routes";
import Link from "next/link";
import { TrendDifference } from "@/app/_components/trend";
import { AssignPotForm } from "./assign-pot-form";
import { NewPot, PotCard } from "./pot-card";
import { PlannedActualCard, PotWeeks, weekOf } from "./planned-actual";
import { PotsFromForm } from "./pots-from-form";
import { PotTopUps } from "./top-ups";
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

/**
 * "volgende termijn € 150,00" when the termijn after `term` gets another amount (a pot's amount changes per termijn,
 * the amount valid on its first day, so a date inside a termijn would mislead), else a later change, if any.
 */
function nextTermHint(pot: PotSummaryDto, cycle: Cycle | undefined, term: Period, amount: number) {
  const nextStart = shiftPeriod(cycle, term, 1).start;
  const next = currentAmount(pot.amounts, nextStart);
  if (next !== amount) return `volgende termijn ${moneyEuros(next)}`;
  const later = amountsHint(pot.amounts, nextStart);
  return later?.startsWith("→") ? later : undefined;
}

/** A saving pot's balance in words. */
function difference(balance: number): string {
  if (balance > 0) return `${moneyEuros(balance)} meer op het potje dan uitgegeven`;
  if (balance < 0) return `${moneyEuros(-balance)} te veel uitgegeven`;
  return "Precies uitgegeven wat erop kwam";
}

export default async function PotsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const todayDay = getToday();
  const today = isoDay(todayDay);
  const cycle = repository.periodCycle();
  const { period, current } = selectedPeriod(cycle, param(params, TERMIJN_PARAM), todayDay);
  const isCurrent = period.start === current.start;
  const isLater = period.start > current.start;
  const termLabel = isCurrent ? "deze termijn" : periodLabel(period, todayDay);
  const { pots, buffer } = repository.potsSummary(todayDay, period.start);
  const scenarios = repository.listScenarios();
  const real = scenarios.find((s) => s.real);
  const withdrawals = repository.listBufferWithdrawals();
  const spendingHref = (day: Day) => periodHref("/uitgaven", periodAt(cycle, day), current);
  const dates = outingDates(repository.listOutings());
  /** Opens the spending's editor on Uitgaven, in the termijn it counts in. */
  const editHref = (spending: SpendingDto) => {
    const base = spendingHref(parseDay(countingDate(spending, dates)));
    return `${base}${base.includes("?") ? "&" : "?"}${EDIT_PARAM}=${spending.id}#uitgave-${spending.id}`;
  };
  const trends = repository.trends(todayDay, { date: isoDay(period.start) });
  /** What a pot gets from the termijn its suggestion would apply to. */
  const plannedFrom = (id: number, from: string) => currentAmount(pots.find((pot) => pot.id === id)!.amounts, parseDay(from));
  const { potsFrom = null } = repository.getSettings();
  const withoutPot = repository.listSpendings({ withoutPot: true });
  const savingPots = pots.filter((pot) => pot.kind === "saving");
  const positive = savingPots.filter((pot) => pot.balance > 0);
  // One color per pot, the same in the pie on every visit (by pot order, not by balance).
  const potColors = assignColors(pots.map((pot) => String(pot.id)));
  const charted = pots
    .map((pot) => {
      const terms = pot.perTerm.map((term) => ({
        start: parseDay(term.start),
        end: parseDay(term.end),
        // Top-ups are money in too; running pots have none.
        contributed: cents(term.contributed + term.toppedUp),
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
      <TermijnHeader cycle={cycle} period={period} current={current} today={todayDay} />

      {savingPots.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Verdeling</CardTitle>
            <CardDescription>Saldo per spaarpotje (de verdeling van de buffer), alleen met een positief saldo.</CardDescription>
          </CardHeader>
          <CardContent>
            {positive.length > 0 ? (
              <PieChart
                title="Saldo per spaarpotje"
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
            <CardDescription>
              Per potje: ingelegd (met bijstortingen) en uitgegeven, opgeteld over de termijnen.
            </CardDescription>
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

      {pots.length > 0 && (
        <PlannedActualCard pots={pots} label={termLabel} href={(pot) => periodHref(potHref(pot.id), period, current)} />
      )}

      {trends.pots.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Vergeleken met eerder</CardTitle>
            <CardDescription>
              Per potje uitgegeven in {termLabel}
              {isCurrent ? " tot nu" : ""} tegenover eerdere termijnen op hetzelfde punt, en een voorstel per termijn uit
              wat er werkelijk uitging. Toepassen kan op de pagina van het potje.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <table className="w-full text-xs sm:text-sm">
              <thead className="text-muted-foreground text-left">
                <tr>
                  <th className="py-2 pr-2 font-medium">Potje</th>
                  <th className="py-2 pr-2 text-right font-medium">{isCurrent ? "Tot nu" : "Uitgegeven"}</th>
                  <th className="py-2 pr-2 text-right font-medium">Eerder</th>
                  <th className="py-2 pr-2 text-right font-medium">+/−</th>
                  <th className="py-2 text-right font-medium">Voorstel</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {trends.pots.map((pot) => (
                  <tr key={pot.id} className="border-t">
                    <td className="py-2 pr-2">
                      <Link href={periodHref(potHref(pot.id), period, current)} className="underline">
                        {pot.name}
                      </Link>
                    </td>
                    <td className="py-2 pr-2 text-right">{moneyEuros(pot.trend.term.soFar)}</td>
                    <td className="py-2 pr-2 text-right">
                      {pot.trend.term.average === null ? "–" : moneyEuros(pot.trend.term.average)}
                    </td>
                    <td className="py-2 pr-2 text-right font-medium">
                      <TrendDifference comparison={pot.trend.term} />
                    </td>
                    <td className="py-2 text-right">
                      {pot.estimate ? (
                        <>
                          {moneyEuros(pot.estimate.suggested)}
                          <span className="text-muted-foreground block text-xs">
                            gepland {moneyEuros(plannedFrom(pot.id, pot.estimate.from))}
                          </span>
                        </>
                      ) : (
                        "–"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Bufferrekening</CardTitle>
          <CardDescription>
            Echte rekening voor onregelmatige aankopen, verdeeld over spaarpotjes
            die alleen hier bestaan. Een aankoop uit een spaarpotje betaal je van
            de lopende rekening; daarna boek je het terug van de buffer. Lopende
            potjes blijven op de lopende rekening.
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
            <span>Spaarpotjes samen</span>
            <span className={cn(buffer.pots < 0 && "text-red-400")}>{moneyEuros(buffer.pots)}</span>
          </p>
          <p className="flex justify-between">
            <span>Per termijn naar de buffer</span>
            <span>{moneyEuros(buffer.perTerm)}</span>
          </p>
          <p className="flex justify-between border-t pt-1 text-base font-medium">
            <span>Nog over te boeken naar lopende rekening</span>
            <span className={cn(buffer.toWithdraw < 0 && "text-red-400")}>{moneyEuros(buffer.toWithdraw)}</span>
          </p>
          {buffer.toWithdraw < 0 && (
            <p className="text-muted-foreground text-xs">
              Negatief: er is meer teruggeboekt dan er uit spaarpotjes is uitgegeven.
            </p>
          )}
          <BufferWithdrawals transfers={withdrawals} today={today} />
        </CardContent>
      </Card>

      {pots.map((pot) => {
        const paused = pausedReason(pot, real, today);
        const amountHint = (term: Period, amount: number) => {
          const hint = nextTermHint(pot, cycle, term, amount);
          return hint && <span className="text-muted-foreground block text-xs">{hint}</span>;
        };
        const spendings = repository.listSpendings({ potId: pot.id });
        const topUps = pot.kind === "saving" ? repository.listPotTopUps({ potId: pot.id }) : [];
        const recent = spendings.slice(0, RECENT);
        const selected = pot.selected;
        const thisWeek = isCurrent ? weekOf(selected.weeks, todayDay) : undefined;
        return (
          <PotCard
            key={pot.id}
            id={`potje-${pot.id}`}
            pot={pot}
            kindLocked={spendings.length > 0 || topUps.length > 0}
            scenarios={scenarios}
            today={today}
            title={
              <>
                <Link href={periodHref(potHref(pot.id), period, current)} className="hover:underline">
                  {pot.name}
                </Link>
                <span
                  className={cn(
                    "ml-2 rounded px-1.5 py-0.5 text-xs font-normal",
                    pot.kind === "running" ? "bg-sky-500/15 text-sky-400" : "bg-emerald-500/15 text-emerald-400",
                  )}
                >
                  {potKindLabels[pot.kind]}
                </span>
                {paused && (
                  <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-xs font-normal text-amber-400">
                    {paused}
                  </span>
                )}
              </>
            }
          >
            <div className="space-y-1 text-sm tabular-nums">
              {pot.note && <p className="text-muted-foreground">{pot.note}</p>}
              {pot.kind === "running" ? (
                <>
                  <p className="flex justify-between text-base font-medium">
                    <span>{isCurrent ? "Nog deze termijn" : `Over in ${termLabel}`}</span>
                    <span className={cn(selected.balance < 0 && "text-red-400")}>{moneyEuros(selected.balance)}</span>
                  </p>
                  {thisWeek && (
                    <p className="flex justify-between font-medium">
                      <span>Nog deze week</span>
                      <span className={cn(thisWeek.available < 0 && "text-red-400")}>
                        {moneyEuros(thisWeek.available)}
                      </span>
                    </p>
                  )}
                  <p className="text-muted-foreground text-xs">
                    Wat een week over is, schuift door naar de volgende; aan het eind van de termijn vervalt het.
                  </p>
                  <p className="flex justify-between">
                    <span>Budget {termLabel}</span>
                    <span className="text-right">
                      {moneyEuros(selected.contributed)}
                      {selected.contributed > 0 && amountHint(period, selected.contributed)}
                    </span>
                  </p>
                  <p className="flex justify-between">
                    <span>Uitgegeven {termLabel}</span>
                    <span>{moneyEuros(selected.spent)}</span>
                  </p>
                  {selected.balance < 0 && (
                    <p className="text-red-400">{moneyEuros(-selected.balance)} over het budget van {termLabel}</p>
                  )}
                  {selected.weeks.length > 0 && (
                    <div className="pt-2">
                      <PotWeeks weeks={selected.weeks} today={todayDay} />
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p className="flex justify-between text-base font-medium">
                    <span>Saldo</span>
                    <span className={cn(pot.balance < 0 && "text-red-400")}>{moneyEuros(pot.balance)}</span>
                  </p>
                  <p className="flex justify-between">
                    <span>Per termijn</span>
                    <span className="text-right">
                      {moneyEuros(pot.amountPerTerm)}
                      {amountHint(current, pot.amountPerTerm)}
                    </span>
                  </p>
                  <p className="flex justify-between">
                    <span>Ingelegd sinds {fullDate(pot.from)}</span>
                    <span>{moneyEuros(pot.contributed)}</span>
                  </p>
                  {pot.toppedUp > 0 && (
                    <p className="flex justify-between">
                      <span>Bijgestort</span>
                      <span>{moneyEuros(pot.toppedUp)}</span>
                    </p>
                  )}
                  <p className="flex justify-between">
                    <span>Uitgegeven</span>
                    <span>{moneyEuros(pot.spent)}</span>
                  </p>
                  {pot.prepaid !== 0 && (
                    <p className="text-muted-foreground flex justify-between text-xs">
                      <span>Waarvan voor een uitje in een latere termijn</span>
                      <span>{moneyEuros(pot.prepaid)}</span>
                    </p>
                  )}
                  <p className={cn("text-muted-foreground", pot.balance < 0 && "text-red-400")}>
                    {difference(pot.balance)}
                  </p>
                  <div className="space-y-1 border-t pt-2">
                    <p className="font-medium first-letter:uppercase">{termLabel}</p>
                    <p className="flex justify-between">
                      <span>Ingelegd</span>
                      <span>{moneyEuros(selected.contributed)}</span>
                    </p>
                    {selected.toppedUp > 0 && (
                      <p className="flex justify-between">
                        <span>Bijgestort</span>
                        <span>{moneyEuros(selected.toppedUp)}</span>
                      </p>
                    )}
                    <p className="flex justify-between">
                      <span>Uitgegeven</span>
                      <span>{moneyEuros(selected.spent)}</span>
                    </p>
                    <p className="flex justify-between">
                      <span>{isLater ? "Verwacht saldo aan het eind" : isCurrent ? "Saldo deze termijn" : "Saldo aan het eind"}</span>
                      <span className={cn(selected.balance < 0 && "text-red-400")}>{moneyEuros(selected.balance)}</span>
                    </p>
                  </div>
                </>
              )}
              {pot.averageSpentPerTerm !== null && (
                <p className="flex justify-between">
                  <span>
                    Gemiddeld per termijn ({pot.perTerm.length})
                  </span>
                  <span
                    className={cn(pot.averageSpentPerTerm > pot.amountPerTerm && "text-red-400")}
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
                        href={spendingHref(parseDay(countingDate(spending, dates)))}
                        className="text-muted-foreground w-24 shrink-0 underline"
                      >
                        {fullDate(spending.date)}
                      </Link>
                      <Link href={spendingDetailHref(spending.id)} className="min-w-0 flex-1 truncate hover:underline">
                        {spending.description}
                      </Link>
                      {spending.cash && <CashMarker />}
                      <span className={cn(spending.amount < 0 && "text-green-400")}>
                        {moneyEuros(spending.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <Link href={periodHref(potHref(pot.id), period, current)} className="text-sm underline">
                Uitgaven per termijn en week
              </Link>
            </div>

            {pot.kind === "saving" && <PotTopUps potId={pot.id} topUps={topUps} today={today} />}
          </PotCard>
        );
      })}

      <NewPot scenarios={scenarios} today={today} />

      <Card id="zonder-potje">
        <CardHeader>
          <CardTitle>Zonder potje{withoutPot.length > 0 && `: ${withoutPot.length}`}</CardTitle>
          <CardDescription>
            {potsFrom
              ? `Uitgaven vanaf ${fullDate(potsFrom)} zonder potje. Geef ze er een op Uitgaven.`
              : "Kies een datum: daarna hoort elke uitgave bij een potje en staan uitgaven zonder potje hier."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {potsFrom &&
            (withoutPot.length === 0 ? (
              <p className="text-muted-foreground text-sm">Alles heeft een potje.</p>
            ) : (
              <ul className="space-y-1 text-sm tabular-nums">
                {withoutPot.map((spending) => (
                  <li key={spending.id} className="flex items-center gap-2">
                    <span className="text-muted-foreground w-24 shrink-0">{fullDate(spending.date)}</span>
                    <span className="min-w-0 flex-1 truncate">{spending.description}</span>
                    {spending.cash && <CashMarker />}
                    <span className={cn(spending.amount < 0 && "text-green-400")}>{moneyEuros(spending.amount)}</span>
                    <Link href={editHref(spending)} className="underline">
                      Bewerken
                    </Link>
                  </li>
                ))}
              </ul>
            ))}
          <PotsFromForm potsFrom={potsFrom} />
        </CardContent>
      </Card>

      {pots.length > 0 && (
        <Card id="toewijzen">
          <CardHeader>
            <CardTitle>Oude uitgaven toewijzen</CardTitle>
            <CardDescription>
              Geef uitgaven zonder potje in één keer een potje, op categorie, uitje en/of periode: eerst bekijken, dan
              toewijzen. Uitgaven van voor de start van het potje tellen alleen in het verloop en het voorstel, niet in
              het saldo of de buffer. Wat je niet toewijst blijft gewoon onder zijn categorie en uitje.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AssignPotForm
              pots={pots.map((pot) => ({ id: pot.id, name: pot.name }))}
              categories={repository.listCategories().map((category) => ({ id: category.id, name: category.name }))}
              outings={repository
                .listOutings()
                .map((outing) => ({ id: outing.id, name: outing.name, date: outing.date }))
                .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))}
            />
          </CardContent>
        </Card>
      )}
    </>
  );
}
