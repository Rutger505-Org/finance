import { BalancesCard, type AccountBalance } from "@/app/_components/overview/balances-card";
import { FreeToSpendCard } from "@/app/_components/overview/free-to-spend-card";
import { PeriodCard } from "@/app/_components/overview/period-card";
import { TermNetCard } from "@/app/_components/overview/term-net-card";
import { WeekRoomCard, type WeekRoom } from "@/app/_components/overview/week-room-card";
import { TrendCard } from "@/app/_components/overview/trend-card";
import { WhereCard } from "@/app/_components/overview/where-card";
import { TermBudgetCard } from "@/app/_components/term-budget-card";
import { WithoutPotWarning } from "@/app/_components/without-pot-warning";
import { PlannedActualCard, weekOf } from "@/app/potjes/planned-actual";
import { ACCOUNT_PARAM, CASH_KEY, accountKey } from "@/app/saldo/_components/types";
import { ScenarioPicker, TermijnHeader } from "@/components/pickers";
import { Card, CardHeader, CardDescription } from "@/components/ui/card";
import { accountLabel } from "@/lib/finance/balances";
import { termNet } from "@/lib/finance/budget";
import { isoDay, parseDay, type Day } from "@/lib/finance/dates";
import { periodComparison, toInsightSpending, topTotals } from "@/lib/finance/insights";
import { periodHref, periodRange, selectedPeriod, shiftPeriod, TERMIJN_PARAM, type Period } from "@/lib/finance/period";
import { savingsBalance } from "@/lib/finance/savings";
import type { ScenarioDto } from "@/lib/finance/schemas";
import { counted, outingDates, sum } from "@/lib/finance/spending";
import { termijnSpendings } from "@/lib/finance/spending-overview";
import { periodLabel } from "@/lib/format";
import { potHref } from "@/lib/routes";
import { SCENARIO_PARAM } from "@/lib/scenario";
import { CATEGORY_PARAM, COUNTERPARTY_PARAM, NONE } from "@/lib/spending-filter";
import { param, withParams, type SearchParams } from "@/lib/url";
import { hasBufferAccount, today as getToday, repository } from "@/server/finance";
import { expenseItem, incomeItem, scenarioItems, usesSavings } from "@/server/finance/budget";
import { selectedScenario } from "@/server/scenario";
import type { Metadata } from "next";
import Link from "next/link";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: { absolute: "Overzicht · Financiën" } };

const cents = (euros: number) => Math.round(euros * 100);

const nameOf = (list: { id: number; name: string }[], none: string) => (id: number | null) =>
  id === null ? none : (list.find((item) => item.id === id)?.name ?? `#${id}`);

/**
 * Overzicht, level 1 of Overzicht → Posten/Potjes/Uitgaven/Spaargeld/Saldo → detail: the whole picture of the chosen
 * termijn (`?termijn=`) and scenario (`?scenario=`). Now: free to spend and this week's room in the running pots; the
 * plan per termijn (incomes, fixed costs, pots, nog te verdelen); per pot planned vs spent; the termijn's net result;
 * spending and where it went; balances. Every block links one level down. Real numbers (pots, net, spending,
 * balances) only for the real scenario; another scenario shows its plan.
 */
export default async function OverviewPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const today = getToday();
  const { scenarios, selected } = await selectedScenario(param(params, SCENARIO_PARAM));
  const real = scenarios.find((s) => s.real);
  const cycle = repository.periodCycle();
  const { period, current } = selectedPeriod(cycle, param(params, TERMIJN_PARAM), today);
  const isCurrent = period.start === current.start;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold">Overzicht</h1>
        {scenarios.length > 1 && <ScenarioPicker scenarios={scenarios} selected={selected} />}
      </div>
      <TermijnHeader cycle={cycle} period={period} current={current} today={today} />
      <WithoutPotWarning />
      {selected.real ? (
        <RealOverview selected={selected} period={period} current={current} isCurrent={isCurrent} today={today} />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardDescription>
                {selected.name} is een vergelijking: hieronder het plan van deze situatie. Potjes, netto, uitgaven en
                saldo zijn echte cijfers en staan bij {real?.name ?? "de echte situatie"}.
              </CardDescription>
            </CardHeader>
          </Card>
          <TermBudgetCard scenario={selected} real={real} today={today} chart />
        </>
      )}
    </>
  );
}

function RealOverview({
  selected,
  period,
  current,
  isCurrent,
  today,
}: {
  selected: ScenarioDto;
  period: Period;
  current: Period;
  isCurrent: boolean;
  today: Day;
}) {
  const termLabel = isCurrent ? "deze termijn" : periodLabel(period, today);
  const href = (path: string) => periodHref(path, period, current);
  const termijnParam = isCurrent ? null : isoDay(period.start);
  const spendingsHref = (changes: Record<string, string>) => withParams("/uitgaven", "", { [TERMIJN_PARAM]: termijnParam, ...changes });
  const filterValue = (id: number | null) => (id === null ? NONE : String(id));

  const { pots } = repository.potsSummary(today, period.start);
  const running = isCurrent ? repository.potsSummary(today).pots.filter((pot) => pot.kind === "running" && pot.current.weeks.length > 0) : [];
  const weekRooms = running.flatMap((pot): WeekRoom[] => {
    const week = weekOf(pot.current.weeks, today);
    return week ? [{ id: pot.id, name: pot.name, href: potHref(pot.id), available: week.available }] : [];
  });
  const week = running.length > 0 ? (weekOf(running[0].current.weeks, today) ?? null) : null;

  // Spending as Uitgaven counts it (counting rule, excluded categories out).
  const range = periodRange(period);
  const categories = repository.listCategories();
  const outings = repository.listOutings();
  const counterparties = repository.listCounterparties();
  const raw = repository.listSpendings();
  const { overview } = termijnSpendings(raw, { categories, outings }, range);
  const received = repository.listOneOffIncomes(range).reduce((total, income) => total + cents(income.amount), 0);
  const { incomes, expenses } = scenarioItems(selected.id);
  const net = termNet(
    {
      incomes: incomes.map(incomeItem),
      expenses: expenses.map(expenseItem),
      oneOffIncomes: received / 100,
      spent: overview.total / 100,
    },
    period,
  );

  // The comparison with earlier termijnen: through today when it's running, in full when it's over.
  const dates = outingDates(outings);
  const insight = counted(raw, categories)
    .map((s) => toInsightSpending(s, dates))
    .filter((s) => s.day <= today);
  const asOf = Math.max(period.start, Math.min(today, period.end));
  const thisPeriod = insight.filter((s) => s.day >= period.start && s.day <= asOf);
  const receivedSoFar = sum(
    repository.listOneOffIncomes(periodRange({ start: period.start, end: asOf })).map((income) => ({ amount: cents(income.amount) })),
  );
  const savings = usesSavings(selected, today);

  return (
    <>
      <div className="grid gap-6 md:grid-cols-2">
        <FreeToSpendCard current={repository.overview(today).current} today={today} />
        {weekRooms.length > 0 && <WeekRoomCard pots={weekRooms} week={week} today={today} />}
      </div>
      <TermBudgetCard scenario={selected} today={today} chart />
      {pots.length > 0 && (
        <PlannedActualCard
          pots={pots}
          label={termLabel}
          title="Potjes: gepland en uitgegeven"
          href={(pot) => href(potHref(pot.id))}
          footer={
            <Link href={href("/potjes")} className="mt-3 inline-block text-sm underline">
              Alle potjes
            </Link>
          }
        />
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <TermNetCard
          net={net}
          label={termLabel}
          isCurrent={isCurrent}
          links={{
            incomes: "/posten#inkomsten",
            fixedCosts: "/posten#vaste-lasten",
            oneOff: href("/uitgaven/losse-inkomsten"),
            spent: href("/uitgaven"),
          }}
        />
        <BalancesCard accounts={balances(today, savings)} savings={savings} />
        <PeriodCard
          comparison={periodComparison(insight, period, shiftPeriod(repository.periodCycle(), period, -1), asOf, shiftPeriod(repository.periodCycle(), period, -2))}
          label={periodLabel(period, today)}
          isCurrent={isCurrent}
          received={receivedSoFar}
          href={href("/uitgaven")}
        />
        <WhereCard
          categories={topTotals(thisPeriod, "categoryId")}
          counterparties={topTotals(thisPeriod, "counterpartyId", 5, true)}
          categoryName={nameOf(categories, "Geen categorie")}
          counterpartyName={nameOf(counterparties, "Onbekend")}
          categoryHref={(id) => spendingsHref({ [CATEGORY_PARAM]: filterValue(id) })}
          counterpartyHref={(id) => spendingsHref({ [COUNTERPARTY_PARAM]: filterValue(id) })}
          footer={
            <p className="text-muted-foreground text-sm">
              <Link href={href("/uitgaven")} className="underline">
                Alle uitgaven
              </Link>
              {" · "}
              <Link href={href("/uitgaven/uitjes")} className="underline">
                Uitjes
              </Link>
              {" · "}
              <Link href="/uitgaven/categorieen" className="underline">
                Categorieën
              </Link>
              {" · "}
              <Link href="/uitgaven/tegenrekeningen" className="underline">
                Tegenrekeningen
              </Link>
            </p>
          }
        />
      </div>
      <TrendCard trends={repository.trends(today, { date: isoDay(period.start) })} isCurrent={isCurrent} today={today} potsHref={href("/potjes")} />
    </>
  );
}

const saldoHref = (key: string) => `/saldo?${ACCOUNT_PARAM}=${key}`;

/** Cash, only once there is a cash movement or cash spending; dated by the latest of them through `today`. */
function cashBalance(today: Day): AccountBalance[] {
  const cash = repository.cashSummary(today);
  if (!cash.any) return [];
  const last = cash.entries.filter((entry) => entry.date <= isoDay(today)).at(-1);
  return [
    {
      key: "cash",
      label: "Contant",
      href: saldoHref(CASH_KEY),
      amount: cents(cash.balance),
      day: last ? parseDay(last.date) : null,
    },
  ];
}

/** Latest checkpoint per account; savings accounts only when the scenario uses them. */
function balances(today: Day, savings: boolean): AccountBalance[] {
  const latest = (account: "current" | "fixed" | "buffer"): AccountBalance => {
    const row = repository.listBalances({ account, limit: 1 })[0];
    return {
      key: account,
      label: accountLabel[account],
      href: saldoHref(accountKey(account, null)),
      amount: row ? cents(row.amount) : null,
      day: row ? parseDay(row.date) : null,
    };
  };
  return [
    latest("current"),
    latest("fixed"),
    ...(hasBufferAccount() ? [latest("buffer")] : []),
    ...(savings
      ? repository.listSavingsAccounts().map((account): AccountBalance => {
          const amount = savingsBalance(account);
          const dates = [account.balance?.date, ...account.transfers.map((t) => t.date)].filter((d) => d !== undefined);
          return {
            key: `savings-${account.id}`,
            label: account.name,
            href: saldoHref(accountKey("savings", account.id)),
            amount: amount === null ? null : cents(amount),
            day: amount === null ? null : parseDay(dates.sort().at(-1)!),
          };
        })
      : []),
    ...cashBalance(today),
  ];
}
