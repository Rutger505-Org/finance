import { BalancesCard, type AccountBalance } from "@/app/_components/overview/balances-card";
import { CategoryPeriodCard } from "@/app/_components/overview/category-period-card";
import { FactsCard } from "@/app/_components/overview/facts-card";
import { FreeToSpendCard } from "@/app/_components/overview/free-to-spend-card";
import { OutingsCard } from "@/app/_components/overview/outings-card";
import { PeriodCard } from "@/app/_components/overview/period-card";
import { WeeklyCard } from "@/app/_components/overview/weekly-card";
import { WhereCard } from "@/app/_components/overview/where-card";
import { accountLabel } from "@/lib/finance/balances";
import { dayFromYMD, isoDay, parseDay, toYMD, type Day } from "@/lib/finance/dates";
import {
  busiestWeekday,
  categoryComparisons,
  daysSinceLastSpending,
  lastOutings,
  mostExpensiveDay,
  mostExpensiveOuting,
  mostVisitedCounterparty,
  periodComparison,
  toInsightSpending,
  topTotals,
  weekdayNames,
  weeklyTotals,
  type InsightSpending,
} from "@/lib/finance/insights";
import { periodAt, shiftPeriod } from "@/lib/finance/period";
import { savingsBalance } from "@/lib/finance/savings";
import { outingTotals, recurringOutings, trendStats } from "@/lib/finance/outing-trend";
import { counted, potTotals } from "@/lib/finance/spending";
import { dateLong, money, periodLabel } from "@/lib/format";
import { hasBufferAccount, today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: { absolute: "Overzicht · Financiën" } };

const cents = (euros: number) => Math.round(euros * 100);

const nameOf = (list: { id: number; name: string }[], none: string) => (id: number | null) =>
  id === null ? none : (list.find((item) => item.id === id)?.name ?? `#${id}`);

/** Dashboard: free to spend, this termijn (total + per category), per week, where it goes, outings, balances and a few fun facts. */
export default function OverviewPage() {
  const today = getToday();
  const raw = repository.listSpendings();
  const categories = repository.listCategories();
  // Excluded categories don't count in the insights; outings keep every spending.
  const spendings = counted(raw, categories)
    .map(toInsightSpending)
    .filter((s) => s.day <= today);
  const cycle = repository.periodCycle();
  const period = periodAt(cycle, today);
  const previousPeriod = shiftPeriod(cycle, period, -1);
  const thisPeriod = spendings.filter((s) => s.day >= period.start);
  const fromPots = potTotals(
    raw
      .filter((s) => s.date >= isoDay(period.start) && s.date <= isoDay(today))
      .map((s) => ({ ...s, amount: cents(s.amount) })),
  );
  const categoryName = nameOf(categories, "Geen categorie");
  const counterpartyName = nameOf(repository.listCounterparties(), "Onbekend");

  return (
    <>
      <h1 className="text-2xl font-semibold">Overzicht</h1>
      <FreeToSpendCard current={repository.overview(today).current} today={today} />
      <div className="grid gap-6 md:grid-cols-2">
        <PeriodCard
          comparison={periodComparison(spendings, period, previousPeriod, today)}
          label={periodLabel(period, today)}
          note={
            fromPots.count > 0
              ? `${fromPots.count} uit potjes (${money(fromPots.amount)}) ${fromPots.count === 1 ? "telt" : "tellen"} niet mee.`
              : undefined
          }
        />
        <CategoryPeriodCard
          categories={categoryComparisons(spendings, period, previousPeriod, today).map(({ id, comparison }) => ({
            key: id === null ? "none" : String(id),
            name: categoryName(id),
            comparison,
          }))}
        />
        <WhereCard
          categories={topTotals(thisPeriod, "categoryId")}
          counterparties={topTotals(thisPeriod, "counterpartyId", 5, true)}
          categoryName={categoryName}
          counterpartyName={counterpartyName}
        />
        <WeeklyCard weeks={weeklyTotals(spendings, today)} />
        <OutingsCard {...outingsSummary(raw, today)} />
        <BalancesCard accounts={balances()} />
        <FactsCard facts={facts(spendings, today, counterpartyName)} />
      </div>
    </>
  );
}

function outingsSummary(raw: { outingId: number | null; amount: number }[], today: Day) {
  const outings = repository.listOutings();
  const totals = outingTotals(raw);
  const top = mostExpensiveOuting(outings, totals);
  return {
    last: lastOutings(outings, totals, today),
    mostExpensive: top && { name: top.name, day: top.date === null ? null : parseDay(top.date), total: top.total },
    recurring: recurringOutings(outings, totals)
      .map((group) => ({ name: group.name, count: group.points.length, average: trendStats(group.points)!.average }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "nl"))
      .slice(0, 5),
  };
}

function balances(): AccountBalance[] {
  const latest = (account: "current" | "fixed" | "buffer"): AccountBalance => {
    const row = repository.listBalances({ account, limit: 1 })[0];
    return {
      key: account,
      label: accountLabel[account],
      amount: row ? cents(row.amount) : null,
      day: row ? parseDay(row.date) : null,
    };
  };
  return [
    latest("current"),
    latest("fixed"),
    ...(hasBufferAccount() ? [latest("buffer")] : []),
    ...repository.listSavingsAccounts().map(
      (account): AccountBalance => {
        const amount = savingsBalance(account);
        const dates = [account.balance?.date, ...account.transfers.map((t) => t.date)].filter((d) => d !== undefined);
        return {
          key: `savings-${account.id}`,
          label: account.name,
          amount: amount === null ? null : cents(amount),
          day: amount === null ? null : parseDay(dates.sort().at(-1)!),
        };
      },
    ),
  ];
}

function facts(spendings: InsightSpending[], today: Day, counterpartyName: (id: number | null) => string): string[] {
  const list: string[] = [];
  const day = mostExpensiveDay(spendings);
  if (day) list.push(`Duurste dag ooit: ${dateLong(day.day)}, ${money(day.total)}.`);
  const since = daysSinceLastSpending(spendings, today);
  if (since !== null) {
    list.push(
      since === 0
        ? "Laatste geboekte uitgave: vandaag."
        : since === 1
          ? "Laatste geboekte uitgave: gisteren."
          : `Laatste geboekte uitgave: ${since} dagen geleden.`,
    );
  }
  const visited = mostVisitedCounterparty(spendings, dayFromYMD(toYMD(today).year, 1, 1), today);
  if (visited) {
    list.push(
      `Vaakst dit jaar: ${counterpartyName(visited.id)}, ${visited.count}× voor ${money(visited.amount)} in totaal.`,
    );
  }
  const weekday = busiestWeekday(spendings);
  if (weekday) {
    list.push(`Op ${weekdayNames[weekday.weekday]} geef je het meest uit: ${money(weekday.total)} in totaal.`);
  }
  return list;
}
