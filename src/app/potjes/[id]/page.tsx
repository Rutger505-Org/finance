import { CashMarker } from "@/app/_components/cash-marker";
import { AmountTimelineCard, BackLink, Badge, FactList, type Fact } from "@/app/_components/detail/detail-parts";
import { routeId } from "@/app/_components/items/item-detail";
import { MultiLineChart } from "@/components/charts";
import { TermijnHeader } from "@/components/pickers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { parseAmounts } from "@/lib/finance/amounts";
import { isoDay, parseDay } from "@/lib/finance/dates";
import { periodHref, periodRange, selectedPeriod, TERMIJN_PARAM } from "@/lib/finance/period";
import { potDate } from "@/lib/finance/pots";
import { outingDates } from "@/lib/finance/spending";
import { dateCompact, dateYear, moneyEuros, periodLabel, potKindLabels } from "@/lib/format";
import { debtHref, potHref, spendingHref } from "@/lib/routes";
import { param, type SearchParams } from "@/lib/url";
import { cn } from "@/lib/utils";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TrendLines, TrendWeekChart } from "@/app/_components/trend";
import { PotEstimate } from "../estimate";
import { PotCard } from "../pot-card";
import { PotTopUps } from "../top-ups";
import { PotWeeks, weekOf } from "../pot-weeks";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> };

const cents = (euros: number) => Math.round(euros * 100);
const signed = (euros: number) => (euros > 0 ? `+${moneyEuros(euros)}` : moneyEuros(euros));
const tone = (euros: number) => cn(euros < 0 && "text-red-400", euros > 0 && "text-green-400");

const findPot = async (params: Props["params"]) => {
  const id = routeId((await params).id);
  return id === null ? undefined : (await repository.listPots()).find((pot) => pot.id === id);
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await findPot(params))?.name ?? "Potje" };
}

/**
 * A pot in a termijn (`?termijn=`): planned vs spent, its weeks (running) or balance (saving), every termijn so far,
 * its spendings counting in the termijn, its amount timeline and top-ups. Editing and deleting happen here.
 */
export default async function PotPage({ params, searchParams }: Props) {
  const found = await findPot(params);
  if (!found) notFound();
  const today = getToday();
  const cycle = await repository.periodCycle();
  const { period, current } = selectedPeriod(cycle, param(await searchParams, TERMIJN_PARAM), today);
  const isCurrent = period.start === current.start;
  const termLabel = isCurrent ? "deze termijn" : periodLabel(period, today);
  const pot = (await repository.potsSummary(today, period.start)).pots.find((p) => p.id === found.id)!;
  const selected = pot.selected;
  const thisWeek = isCurrent ? weekOf(selected.weeks, today) : undefined;
  const dates = outingDates(await repository.listOutings());
  const range = periodRange(period);
  const inTerm = (line: { date: string; outingId: number | null }) => {
    const day = potDate(pot, line, dates);
    return day >= range.from && day <= range.to;
  };
  const spendings = (await repository.listSpendings({ potId: pot.id })).filter(
    (spending) => inTerm(spending) && spending.date <= isoDay(today),
  );
  const debts = (await repository.listDebts({ open: true, potId: pot.id })).filter(
    (debt) => inTerm(debt) && debt.date >= pot.from,
  );
  const topUps = pot.kind === "saving" ? await repository.listPotTopUps({ potId: pot.id }) : [];
  const kindLocked = topUps.length > 0 || (await repository.listSpendings({ potId: pot.id })).length > 0;
  const trends = (await repository.trends(today, { date: isoDay(period.start) })).pots.find((p) => p.id === pot.id)!;
  const terms = pot.perTerm.map((term) => ({ ...term, start: parseDay(term.start), end: parseDay(term.end) }));

  const facts: Fact[] = [
    { label: pot.kind === "running" ? "Budget" : "Ingelegd", value: moneyEuros(selected.contributed) },
    ...(selected.toppedUp > 0 ? [{ label: "Bijgestort", value: moneyEuros(selected.toppedUp) }] : []),
    { label: "Uitgegeven", value: moneyEuros(selected.spent) },
    { label: "Verschil", value: <span className={tone(selected.difference)}>{signed(selected.difference)}</span> },
    ...(selected.fromLeftover > 0 ? [{ label: "Betaald uit Over", value: moneyEuros(selected.fromLeftover) }] : []),
  ];
  if (thisWeek) {
    facts.push({
      label: "Nog deze week",
      value: <span className={cn(thisWeek.available < 0 && "text-red-400")}>{moneyEuros(thisWeek.available)}</span>,
    });
  }
  // The current termijn's balance is the headline already.
  if (pot.kind === "saving" && !isCurrent) {
    facts.push({
      label: period.start > current.start ? "Verwacht saldo aan het eind" : "Saldo aan het eind",
      value: <span className={cn(selected.balance < 0 && "text-red-400")}>{moneyEuros(selected.balance)}</span>,
    });
  }

  return (
    <>
      <BackLink href={periodHref("/potjes", period, current)} label="Potjes" />
      <TermijnHeader cycle={cycle} period={period} current={current} today={today} />

      <PotCard
        pot={found}
        kindLocked={kindLocked}
        scenarios={await repository.listScenarios()}
        today={isoDay(today)}
        title={
          <span className="text-xl">
            {pot.name}
            <Badge tone={pot.kind === "running" ? "sky" : "emerald"}>{potKindLabels[pot.kind]}</Badge>
            {!pot.active && <Badge tone="amber">gepauzeerd</Badge>}
          </span>
        }
      >
        <div className="flex flex-wrap items-start justify-between gap-4 sm:flex-nowrap">
          <div className="space-y-1">
            <p className="text-muted-foreground text-sm">
              {pot.kind === "running"
                ? "Budget per termijn van de lopende rekening; wat een week over is schuift door, aan het eind van de termijn gaat het naar Over."
                : "Deel van de bufferrekening; het saldo gaat mee naar de volgende termijn. Is het potje leeg, dan gaat de rest van Over af."}
            </p>
            {pot.note && <p className="text-sm">{pot.note}</p>}
          </div>
          <div className="text-right">
            <p
              className={cn(
                "text-3xl font-semibold tabular-nums",
                (pot.kind === "running" ? selected.balance : pot.balance) < 0 && "text-red-400",
              )}
            >
              {moneyEuros(pot.kind === "running" ? selected.balance : pot.balance)}
            </p>
            <p className="text-muted-foreground text-sm">
              {pot.kind === "running" ? (isCurrent ? "nog deze termijn" : `over in ${termLabel}`) : "saldo nu"}
            </p>
          </div>
        </div>
        <FactList facts={facts} />
      </PotCard>

      <Card>
        <CardHeader>
          <CardTitle>Per termijn</CardTitle>
          <CardDescription>Gepland (met bijstortingen) en uitgegeven per termijn.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {terms.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nog geen termijnen: het potje telt mee vanaf {dateYear(parseDay(pot.from))}.</p>
          ) : (
            <>
              <MultiLineChart
                title={`${pot.name}: gepland en uitgegeven per termijn`}
                series={[
                  {
                    key: "planned",
                    label: "Gepland",
                    points: terms.map((t, i) => ({ key: String(i), x: i, value: cents(t.contributed + t.toppedUp) })),
                  },
                  {
                    key: "spent",
                    label: "Uitgegeven",
                    points: terms.map((t, i) => ({ key: String(i), x: i, value: cents(t.spent) })),
                  },
                ]}
                xDomain={terms.length > 1 ? [0, terms.length - 1] : undefined}
                xLabel={(i) => dateCompact(terms[i].start)}
                pointLabel={(i) => periodLabel(terms[i], today)}
              />
              <table className="w-full text-xs sm:text-sm">
                <thead className="text-muted-foreground text-left">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Termijn</th>
                    <th className="py-1 pr-2 text-right font-medium">Gepland</th>
                    <th className="py-1 pr-2 text-right font-medium">Uitgegeven</th>
                    <th className="py-1 text-right font-medium">{pot.kind === "saving" ? "Saldo" : "Verschil"}</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {[...terms].reverse().map((term) => (
                    <tr key={term.start} className={cn("border-t", term.start === period.start && "bg-muted font-medium")}>
                      <td className="py-1 pr-2">
                        <Link href={periodHref(potHref(pot.id), term, current)} className="underline first-letter:uppercase">
                          {periodLabel(term, today)}
                        </Link>
                      </td>
                      <td className="py-1 pr-2 text-right">{moneyEuros(term.contributed + term.toppedUp)}</td>
                      <td className="py-1 pr-2 text-right">{moneyEuros(term.spent)}</td>
                      <td className={cn("py-1 text-right", tone(pot.kind === "saving" ? term.balance : term.difference))}>
                        {pot.kind === "saving" ? moneyEuros(term.balance) : signed(term.difference)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Vergeleken met eerder</CardTitle>
            <CardDescription>
              Uitgegeven tegenover eerdere termijnen en weken op hetzelfde punt, ook uitgaven van voor de start van het
              potje.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <TrendLines trend={trends.trend} isCurrent={isCurrent} />
            {isCurrent && trends.trend.week.earlier.length > 0 && (
              <TrendWeekChart title={`${pot.name}: uitgegeven per week`} trend={trends.trend} today={today} />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Voorstel bedrag</CardTitle>
            <CardDescription>
              Gemiddelde van wat er werkelijk uitging in de vorige twee hele termijnen. Alleen een voorstel: toepassen
              telt vanaf de volgende termijn.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PotEstimate pot={pot} estimate={trends.estimate} />
          </CardContent>
        </Card>
      </div>

      {selected.weeks.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Per week</CardTitle>
            <CardDescription>Kalenderweken in {termLabel}; wat over is schuift door naar de volgende week.</CardDescription>
          </CardHeader>
          <CardContent>
            <PotWeeks weeks={selected.weeks} today={today} />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>
            Uitgaven {termLabel}: {moneyEuros([...spendings, ...debts].reduce((total, s) => total + s.amount, 0))}
          </CardTitle>
          <CardDescription>
            {pot.kind === "saving"
              ? "Uitgaven gaan van het potje af op de dag dat je ze betaalt, ook voor een uitje later."
              : "Uitgaven van een uitje tellen op de dag van het uitje."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {debts.length > 0 && (
            <ul className="mb-2 divide-y border-b text-sm tabular-nums">
              {debts.map((debt) => (
                <li key={debt.id} className="hover:bg-muted/50 -mx-2 flex items-center gap-3 rounded-md px-2 py-1.5 transition-colors">
                  <span className="text-muted-foreground w-24 shrink-0">{dateYear(parseDay(debt.date))}</span>
                  <Link href={debtHref(debt.id)} className="min-w-0 flex-1 truncate hover:underline">
                    {debt.description}
                    <Badge tone="amber">nog te betalen</Badge>
                  </Link>
                  <span>{moneyEuros(debt.amount)}</span>
                </li>
              ))}
            </ul>
          )}
          {spendings.length === 0 ? (
            <p className="text-muted-foreground text-sm">Geen uitgaven uit dit potje in {termLabel}.</p>
          ) : (
            <ul className="divide-y text-sm tabular-nums">
              {spendings.map((spending) => {
                const counts = potDate(pot, spending, dates);
                return (
                  <li key={spending.id} className="hover:bg-muted/50 -mx-2 flex items-center gap-3 rounded-md px-2 py-1.5 transition-colors">
                    <span className="text-muted-foreground w-24 shrink-0">{dateYear(parseDay(spending.date))}</span>
                    <Link href={spendingHref(spending.id)} className="min-w-0 flex-1 truncate hover:underline">
                      {spending.description}
                      {counts !== spending.date && (
                        <span className="text-muted-foreground ml-1 text-xs">(telt {dateCompact(parseDay(counts))})</span>
                      )}
                      {spending.date < pot.from && (
                        <span className="text-muted-foreground ml-1 text-xs">(voor de start: alleen in het verloop)</span>
                      )}
                    </Link>
                    {spending.cash && <CashMarker />}
                    <span className={cn(spending.amount < 0 && "text-green-400")}>{moneyEuros(spending.amount)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <AmountTimelineCard
          amounts={parseAmounts(pot.amounts)}
          today={today}
          format={moneyEuros}
          description="Per termijn; een termijn krijgt het bedrag dat op zijn eerste dag geldt."
        />
        {pot.kind === "saving" && (
          <Card>
            <CardHeader>
              <CardTitle>Bijstortingen</CardTitle>
            </CardHeader>
            <CardContent>
              <PotTopUps potId={pot.id} topUps={topUps} today={isoDay(today)} />
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
