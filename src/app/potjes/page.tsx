import { LeftoverAccountSelect } from "@/app/_components/overview/leftover-account-select";
import { AssignPotsForm } from "@/app/_components/overview/assign-pots-form";
import { TrendDifference } from "@/app/_components/trend";
import { TermijnHeader } from "@/components/pickers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { hintClass, Tooltip, TooltipRows } from "@/components/ui/tooltip";
import { MUTED_COLOR, potColors } from "@/lib/colors";
import { isoDay, parseDay } from "@/lib/finance/dates";
import { periodHref, selectedPeriod, TERMIJN_PARAM } from "@/lib/finance/period";
import { potSchedule, suggestPot, termShare } from "@/lib/finance/pots";
import type { PotSummaryDto, ScenarioDto, TrendsDto } from "@/lib/finance/schemas";
import { date, dateRange, dateYear, money, moneyEuros, periodLabel } from "@/lib/format";
import { potHref } from "@/lib/routes";
import { NONE, POT_PARAM } from "@/lib/spending-filter";
import { param, withParams, type SearchParams } from "@/lib/url";
import { cn } from "@/lib/utils";
import { today as getToday, repository } from "@/server/finance";
import { scenarioBudget } from "@/server/finance/budget";
import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { AssignPotForm } from "./assign-pot-form";
import { EstimateCell, EstimateInfo } from "./estimate";
import { LeftoverAmount, LeftoverNotes } from "./leftover-row";
import { MoneyPieCard } from "./money-pie-card";
import { NewPot } from "./pot-card";
import { weekOf } from "./pot-weeks";
import { PotsFromForm } from "./pots-from-form";
import { BufferWithdrawals } from "./withdrawals";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Potjes" };

/** `?nieuw` opens "Potje toevoegen" (link from Overzicht's Potjes card without running pots). */
const NEW_POT_PARAM = "nieuw";

const cents = (euros: number) => Math.round(euros * 100);
const fullDate = (iso: string) => dateYear(parseDay(iso));

const estimateHead = (
  <span className="inline-flex items-center gap-1">
    Voorstel <EstimateInfo />
  </span>
);

/** Why a pot gets nothing now, or null when it contributes. */
function pausedReason(pot: PotSummaryDto, real: ScenarioDto | undefined, today: string): string | null {
  if (!pot.active) return "gepauzeerd";
  if (pot.scenarioIds && real && !pot.scenarioIds.includes(real.id)) return "niet in deze situatie";
  if (pot.from > today) return `start ${fullDate(pot.from)}`;
  if (pot.until && pot.until < today) return `gestopt na ${fullDate(pot.until)}`;
  return null;
}

const runningCols = "grid grid-cols-[minmax(9rem,1.4fr)_repeat(2,minmax(5.5rem,1fr))_minmax(10rem,1.6fr)_minmax(6rem,1fr)_minmax(8rem,1.1fr)] items-center gap-x-3";
const savingCols = "grid grid-cols-[minmax(9rem,1.4fr)_repeat(4,minmax(5.5rem,1fr))_minmax(8rem,1.1fr)] items-center gap-x-3";

/**
 * Potjes: a pie of the money after fixed costs, then one table per kind, each row → the pot's page. Running: this week, left in the termijn, spent against the
 * schedule, against earlier termijnen, the suggestion; last "Over", the planned leftover minus overspent pots and spendings without a pot; under it why, and what the account misses. Saving: balance, contribution, spent, average, the suggestion.
 * Then the buffer account and spendings without a pot; adding a pot, the pots' start date and bulk assigning old
 * spendings fold away at the bottom. Editing and top-ups are on the pot's page.
 */
export default async function PotsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const todayDay = getToday();
  const today = isoDay(todayDay);
  const cycle = await repository.periodCycle();
  const { period, current } = selectedPeriod(cycle, param(params, TERMIJN_PARAM), todayDay);
  const isCurrent = period.start === current.start;
  const termLabel = isCurrent ? "deze termijn" : periodLabel(period, todayDay);
  const asOf = Math.max(period.start, Math.min(todayDay, period.end));
  const day = asOf - period.start + 1;
  const share = termShare(period, asOf);
  const { pots, buffer } = await repository.potsSummary(todayDay, period.start);
  const scenarios = await repository.listScenarios();
  const real = scenarios.find((s) => s.real);
  const budget = real && await scenarioBudget(real, todayDay);
  const trends = await repository.trends(todayDay, { date: isoDay(period.start) });
  const trendOf = (id: number) => trends.pots.find((p) => p.id === id)!;
  const colors = potColors(pots);
  const href = (id: number) => periodHref(potHref(id), period, current);
  const { potsFrom = null, leftoverAccountId = null } = await repository.getSettings();
  const savingsAccounts = (await repository.listSavingsAccounts()).map((account) => ({ id: account.id, name: account.name }));
  const withoutPot = await repository.listSpendings({ withoutPot: true });
  const running = pots.filter((pot) => pot.kind === "running");
  const saving = pots.filter((pot) => pot.kind === "saving");
  // An earlier termijn from before the pot model has no Over: everything was without a pot then.
  const over =
    budget && running.length > 0 && (isCurrent || (potsFrom !== null && parseDay(potsFrom) <= period.end))
      ? await repository.leftoverTerm(todayDay, period.start, cents(budget.toDivide))
      : null;
  const potName = (id: number) => pots.find((pot) => pot.id === id)!.name;
  const overHref = `${withParams("/uitgaven", "", { [TERMIJN_PARAM]: isCurrent ? null : isoDay(period.start), [POT_PARAM]: NONE })}#lijst`;
  const sum = (values: number[]) => Math.round(values.reduce((total, value) => total + value * 100, 0)) / 100;

  const name = (pot: PotSummaryDto) => {
    const paused = pausedReason(pot, real, today);
    return (
      <span className="flex min-w-0 items-center gap-2">
        <span className="size-2 shrink-0 rounded-sm" style={{ background: colors.get(pot.id) }} />
        <Link href={href(pot.id)} className="truncate font-medium hover:underline">
          {pot.name}
        </Link>
        {paused && <span className="shrink-0 rounded-full bg-amber-500/15 px-2 text-xs text-amber-400">{paused}</span>}
      </span>
    );
  };

  return (
    <>
      <h1 className="text-2xl font-semibold">Potjes</h1>
      <TermijnHeader cycle={cycle} period={period} current={current} today={todayDay} />

      {budget && budget.pots.items.length > 0 && <MoneyPieCard budget={budget} potColor={(id) => colors.get(id) ?? MUTED_COLOR} />}

      {running.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-2 space-y-0">
            <CardTitle className="text-base">
              Lopend <span className="text-muted-foreground font-normal">· van je lopende rekening, per week</span>
            </CardTitle>
            <span className="text-muted-foreground text-sm tabular-nums">
              {isCurrent && `${moneyEuros(sum(running.map((pot) => weekOf(pot.current.weeks, todayDay)?.available ?? 0)))} deze week · `}
              {moneyEuros(sum(over?.now ? [...running.map((pot) => Math.max(0, pot.selected.balance)), over.now.balance / 100] : running.map((pot) => pot.selected.balance)))} {termLabel}
            </span>
          </CardHeader>
          <CardContent>
            <Table cols={runningCols} head={["Potje", isCurrent ? "Deze week" : "", "Over termijn", "Uitgegeven van gepland", `Eerder op dag ${day}`, estimateHead]} wide="min-w-[48rem]">
              {running.map((pot) => {
                const term = pot.selected;
                const planned = term.contributed + term.toppedUp;
                const week = isCurrent ? weekOf(pot.current.weeks, todayDay) : undefined;
                const schedule = potSchedule(cents(planned), cents(term.spent), period, asOf);
                const carried = week ? Math.round((week.available - week.budget + week.spent) * 100) / 100 : 0;
                const trend = trendOf(pot.id);
                return (
                  <Row key={pot.id} cols={runningCols}>
                    <span className="py-3 text-left">{name(pot)}</span>
                    <span className="font-semibold">
                      {week && (
                        <Tooltip
                          align="end"
                          content={
                            <>
                              <span className="block font-medium">Week {dateRange(parseDay(week.start), parseDay(week.end))}</span>
                              <TooltipRows
                                rows={[
                                  { label: "Budget", value: moneyEuros(week.budget) },
                                  ...(carried !== 0 ? [{ label: carried > 0 ? "Over uit vorige weken" : "Tekort uit vorige weken", value: `${carried > 0 ? "+" : "−"} ${moneyEuros(Math.abs(carried))}` }] : []),
                                  { label: "Uitgegeven", value: `− ${moneyEuros(week.spent)}` },
                                ]}
                              />
                            </>
                          }
                        >
                          <span className={cn(hintClass, week.available < 0 && "text-red-400")}>{moneyEuros(week.available)}</span>
                        </Tooltip>
                      )}
                    </span>
                    <span className={cn(term.balance < 0 && "text-red-400")}>{moneyEuros(term.balance)}</span>
                    <Tooltip
                      as="div"
                      className="pl-4 text-left"
                      content={
                        <>
                          <span className="block font-medium">
                            {moneyEuros(term.spent)} uitgegeven · schema {money(schedule.scheduled)}
                          </span>
                          <span className="text-muted-foreground">Streep = dag {day} van {period.end - period.start + 1}</span>
                        </>
                      }
                    >
                      <p className="text-muted-foreground mb-1 text-xs">
                        {moneyEuros(term.spent)} van {moneyEuros(planned)}
                      </p>
                      <div className="bg-muted relative h-1.5 rounded-full">
                        <div className="h-full rounded-full" style={{ width: `${Math.min(100, planned > 0 ? (term.spent / planned) * 100 : 0)}%`, background: colors.get(pot.id) }} />
                        <div className="bg-foreground absolute -top-[3px] h-3 w-0.5" style={{ left: `${share * 100}%` }} />
                      </div>
                    </Tooltip>
                    <TrendCell trend={trend} day={day} />
                    <span>
                      <EstimateCell pot={pot} estimate={trend.estimate} />
                    </span>
                  </Row>
                );
              })}
              {over && (
                <Row cols={runningCols}>
                  <span className="flex min-w-0 items-center gap-2 py-3 text-left">
                    <span className="size-2 shrink-0 rounded-sm" style={{ background: MUTED_COLOR }} />
                    <Link href={overHref} className="truncate font-medium hover:underline">
                      Over
                    </Link>
                    <span className="text-muted-foreground shrink-0 text-xs">zonder potje</span>
                  </span>
                  <span />
                  <span>{over.now ? <LeftoverAmount over={over} now={over.now} potName={potName} /> : <Unknown />}</span>
                  <Link href={overHref} className="block pl-4 text-left">
                    <span className="text-muted-foreground mb-1 block text-xs">
                      {money(over.spent + over.owed)} {over.now ? `van ${money(over.now.available)}` : "uitgegeven"}
                      {over.owed !== 0 && ` · ${money(over.owed)} schuldig`}
                    </span>
                    {over.now && (
                      <span className="bg-muted block h-1.5 rounded-full">
                        <span
                          className="block h-full rounded-full"
                          style={{ width: `${usedShare(over.spent + over.owed, over.now.available)}%`, background: MUTED_COLOR }}
                        />
                      </span>
                    )}
                  </Link>
                  <Unknown />
                  <Unknown />
                </Row>
              )}
            </Table>
            {over?.now && <LeftoverNotes now={over.now} potName={potName} />}
          </CardContent>
        </Card>
      )}

      {saving.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-2 space-y-0">
            <CardTitle className="text-base">
              Sparen <span className="text-muted-foreground font-normal">· op de bufferrekening, loopt door</span>
            </CardTitle>
            <span className="text-muted-foreground text-sm tabular-nums">{moneyEuros(buffer.pots)} samen</span>
          </CardHeader>
          <CardContent>
            <Table cols={savingCols} head={["Potje", "Saldo", "Inleg per termijn", `Uitgegeven ${termLabel}`, "Gem. per termijn", estimateHead]} wide="min-w-[44rem]">
              {saving.map((pot) => {
                const trend = trendOf(pot.id);
                return (
                  <Row key={pot.id} cols={savingCols}>
                    <span className="py-3 text-left">{name(pot)}</span>
                    <span className="font-semibold">
                      <Tooltip
                        align="end"
                        content={
                          <TooltipRows
                            rows={[
                              { label: `Ingelegd sinds ${fullDate(pot.from)}`, value: moneyEuros(pot.contributed) },
                              ...(pot.toppedUp > 0 ? [{ label: "Bijgestort", value: moneyEuros(pot.toppedUp) }] : []),
                              { label: "Uitgegeven", value: `− ${moneyEuros(pot.spent)}` },
                              ...(pot.fromLeftover > 0 ? [{ label: "Betaald uit Over", value: `+ ${moneyEuros(pot.fromLeftover)}` }] : []),
                              { label: "Saldo", value: moneyEuros(pot.balance), strong: true },
                            ]}
                          />
                        }
                      >
                        <span className={cn(hintClass, pot.balance < 0 && "text-red-400")}>{moneyEuros(pot.balance)}</span>
                      </Tooltip>
                    </span>
                    <span>{moneyEuros(pot.amountPerTerm)}</span>
                    <span className={cn(pot.selected.spent > pot.selected.contributed + pot.selected.toppedUp && "text-amber-400")}>{moneyEuros(pot.selected.spent)}</span>
                    <span className="text-muted-foreground">{pot.averageSpentPerTerm === null ? "–" : moneyEuros(pot.averageSpentPerTerm)}</span>
                    <span>
                      <EstimateCell pot={pot} estimate={trend.estimate} />
                    </span>
                  </Row>
                );
              })}
            </Table>
          </CardContent>
        </Card>
      )}

      {pots.length === 0 && <p className="text-muted-foreground text-sm">Nog geen potjes. Voeg er hieronder een toe.</p>}

      <div className="grid gap-6 md:grid-cols-2">
        <Card id="buffer" className="scroll-mt-4">
          <CardHeader>
            <CardTitle className="text-base">Bufferrekening</CardTitle>
            <CardDescription>
              Waar de spaarpotjes staan. Een aankoop uit een spaarpotje betaal je van lopend en boek je daarna terug.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1 text-sm tabular-nums">
            <Line label={buffer.balance ? `Saldo ${date(parseDay(buffer.balance.date))}` : "Nog geen saldo (bij Saldo)"} value={buffer.balance && moneyEuros(buffer.balance.amount)} />
            {buffer.expected !== null && <Line label="Verwacht vandaag" value={moneyEuros(buffer.expected)} />}
            <Line label="Spaarpotjes samen" value={<span className={cn(buffer.pots < 0 && "text-red-400")}>{moneyEuros(buffer.pots)}</span>} />
            <Line label="Per termijn naar de buffer" value={moneyEuros(buffer.perTerm)} />
            {buffer.toTransfer > 0 && <Line label="Nog over te boeken van lopend" value={<span className="text-amber-400">{moneyEuros(buffer.toTransfer)}</span>} />}
            <p className={cn("flex justify-between gap-3 pt-2 font-semibold", buffer.toWithdraw > 0 ? "text-amber-400" : "text-muted-foreground")}>
              <span>{buffer.toWithdraw > 0 ? "Nog terugboeken naar lopend" : "Niets terug te boeken"}</span>
              <span>{buffer.toWithdraw !== 0 && moneyEuros(buffer.toWithdraw)}</span>
            </p>
            {buffer.toWithdraw < 0 && <p className="text-muted-foreground text-xs">Negatief: er is meer teruggeboekt dan er uit spaarpotjes is uitgegeven.</p>}
            <BufferWithdrawals transfers={await repository.listBufferWithdrawals()} today={today} />
          </CardContent>
        </Card>

        <Card id="zonder-potje" className="scroll-mt-4">
          <CardHeader>
            <CardTitle className="text-base">
              Zonder potje <span className={"text-muted-foreground font-normal"}>· {withoutPot.length}</span>
            </CardTitle>
            <CardDescription>{potsFrom ? `Uitgaven vanaf ${fullDate(potsFrom)} die van Over afgaan. Hoort er toch een bij een potje, kies het dan hier.` : "Kies onder Beheer vanaf wanneer je uitgaven zonder potje hier wilt zien."}</CardDescription>
          </CardHeader>
          <CardContent className="text-sm tabular-nums">
            {potsFrom &&
              (withoutPot.length === 0 ? (
                <p className="text-muted-foreground">Alles heeft een potje.</p>
              ) : (
                <WithoutPot spendings={withoutPot} pots={pots} />
              ))}
          </CardContent>
        </Card>
      </div>

      <section aria-label="Beheer" className="bg-card divide-y overflow-hidden rounded-xl border">
        <Manage id="potje-toevoegen" open={param(params, NEW_POT_PARAM) !== undefined} title="Potje toevoegen">
          <NewPot scenarios={scenarios} today={today} />
        </Manage>
        <Manage title="Uitgaven zonder potje tonen vanaf" hint={potsFrom ? fullDate(potsFrom) : "nog niet gekozen"}>
          <PotsFromForm potsFrom={potsFrom} />
        </Manage>
        {savingsAccounts.length > 0 && (
          <Manage title="Spaarrekening voor wat over is" hint={savingsAccounts.find((account) => account.id === leftoverAccountId)?.name ?? "nog niet gekozen"}>
            <LeftoverAccountSelect accounts={savingsAccounts} selected={leftoverAccountId} />
          </Manage>
        )}
        {pots.length > 0 && (
          <Manage title="Oude uitgaven toewijzen" hint="van vóór de potjes, per categorie of uitje">
            <p className="text-muted-foreground mb-3 text-sm">
              Eerst bekijken, dan toewijzen. Uitgaven van vóór de start van het potje tellen alleen in de vergelijking en het
              voorstel, niet in het saldo of de buffer.
            </p>
            <AssignPotForm
              pots={pots.map((pot) => ({ id: pot.id, name: pot.name }))}
              categories={(await repository.listCategories()).map((category) => ({ id: category.id, name: category.name }))}
              outings={(await repository
                .listOutings())
                .map((outing) => ({ id: outing.id, name: outing.name, date: outing.date }))
                .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))}
            />
          </Manage>
        )}
      </section>
    </>
  );
}

function Table({ cols, head, wide, children }: { cols: string; head: ReactNode[]; wide: string; children: ReactNode }) {
  return (
    <div className="overflow-x-auto md:overflow-visible">
      <div role="table" className={cn(wide, "text-sm tabular-nums")}>
        <div role="row" className={cn(cols, "text-muted-foreground px-2 text-right font-medium")}>
          {head.map((label, index) => (
            <span key={index} role="columnheader" className={cn("py-2", index === 0 && "text-left", index === 3 && cols === runningCols && "pl-4 text-left")}>
              {label}
            </span>
          ))}
        </div>
        {children}
      </div>
    </div>
  );
}

function Row({ cols, children }: { cols: string; children: ReactNode }) {
  return (
    <div role="row" className={cn(cols, "hover:bg-muted/50 rounded-md border-t px-2 text-right transition-colors")}>
      {children}
    </div>
  );
}

const Unknown = () => <span className="text-muted-foreground">–</span>;

/** Bar width in %; full once more is used than there was. */
const usedShare = (used: number, available: number) =>
  used <= 0 ? 0 : available <= 0 ? 100 : Math.min(100, (used / available) * 100);

function TrendCell({ trend, day }: { trend: TrendsDto["pots"][number]; day: number }) {
  const term = trend.trend.term;
  if (term.average === null) return <span className="text-muted-foreground">–</span>;
  return (
    <Tooltip
      align="end"
      content={
        <>
          <span className="block font-medium">Op dag {day} van eerdere termijnen</span>
          <TooltipRows
            rows={[
              { label: "Nu", value: moneyEuros(term.soFar) },
              { label: `Gemiddeld, ${term.earlier.length} ${term.earlier.length === 1 ? "termijn" : "termijnen"}`, value: moneyEuros(term.average) },
            ]}
          />
        </>
      }
    >
      <span className={hintClass}>
        <TrendDifference comparison={term} />
      </span>
    </Tooltip>
  );
}

function Line({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <p className="flex justify-between gap-3 border-b py-1">
      <span>{label}</span>
      <span>{value}</span>
    </p>
  );
}

function Manage({ id, open, title, hint, children }: { id?: string; open?: boolean; title: string; hint?: string; children: ReactNode }) {
  return (
    <details id={id} open={open} className="group scroll-mt-4">
      <summary className="hover:bg-muted/50 flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-6 text-sm transition-colors [&::-webkit-details-marker]:hidden">
        <span>
          {title} {hint && <span className="text-muted-foreground">· {hint}</span>}
        </span>
        <ChevronRight className="text-muted-foreground size-4 transition-transform group-open:rotate-90" aria-hidden />
      </summary>
      <div className="px-6 pt-1 pb-5">{children}</div>
    </details>
  );
}

async function WithoutPot({ spendings, pots }: { spendings: Awaited<ReturnType<typeof repository.listSpendings>>; pots: PotSummaryDto[] }) {
  const active = pots.filter((pot) => pot.active);
  const all = await repository.listSpendings();
  const ids = new Set(active.map((pot) => pot.id));
  return (
    <AssignPotsForm
      pots={active.map((pot) => ({ id: pot.id, name: pot.name }))}
      rows={spendings.map((s) => ({
        id: s.id,
        description: s.description,
        date: date(parseDay(s.date)),
        amount: moneyEuros(s.amount),
        suggested: suggestPot(s, all, ids),
      }))}
    />
  );
}

