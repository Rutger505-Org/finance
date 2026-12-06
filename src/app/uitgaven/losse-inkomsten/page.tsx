import { ListCard } from "@/components/add-toggle";
import { MultiLineChart } from "@/components/charts";
import { TermijnHeader } from "@/components/pickers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isoDay, parseDay } from "@/lib/finance/dates";
import { chartPeriods, periodTotals } from "@/lib/finance/outing-trend";
import { selectedPeriod, TERMIJN_PARAM } from "@/lib/finance/period";
import { dateCompact, moneyEuros, periodLabel } from "@/lib/format";
import { param, type SearchParams } from "@/lib/url";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import { OneOffIncomeForm } from "./_components/one-off-income-form";
import { OneOffIncomeList } from "./_components/one-off-income-list";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Losse inkomsten" };

const TITLE = "Losse inkomsten";

/** Termijn picker, losse inkomsten per termijn, then the chosen termijn's list. */
export default async function OneOffIncomesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const todayDay = getToday();
  const today = isoDay(todayDay);
  const cycle = repository.periodCycle();
  const { period, current } = selectedPeriod(cycle, param(params, TERMIJN_PARAM), todayDay);
  const counterparties = repository.listCounterparties();
  const all = repository.listOneOffIncomes();
  const from = isoDay(period.start);
  const to = isoDay(period.end);
  const incomes = all.filter((income) => income.date >= from && income.date <= to);
  const total = incomes.reduce((sum, income) => sum + income.amount, 0);

  const groups = [
    { name: TITLE, points: all.map((income) => ({ day: parseDay(income.date), total: Math.round(income.amount * 100) })) },
  ];
  const periods = chartPeriods(cycle, groups, current);
  const [trend] = periodTotals(groups, periods);

  return (
    <>
      <TermijnHeader cycle={cycle} period={period} current={current} today={todayDay} />

      {periods.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Per termijn</CardTitle>
            <CardDescription>
              Losse inkomsten per termijn, de laatste {periods.length === 1 ? "termijn" : `${periods.length} termijnen`}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <MultiLineChart
              title="Losse inkomsten per termijn"
              series={[
                {
                  key: "losse-inkomsten",
                  label: TITLE,
                  points: trend.values.map((value, i) => ({ key: String(i), x: i, value })),
                },
              ]}
              xDomain={periods.length > 1 ? [0, periods.length - 1] : undefined}
              xLabel={(i) => dateCompact(periods[i].start)}
              pointLabel={(i) => periodLabel(periods[i], todayDay)}
            />
          </CardContent>
        </Card>
      )}

      <ListCard
        title={<>Totaal: {moneyEuros(total)}</>}
        description={`${incomes.length} ${incomes.length === 1 ? "losse inkomst" : "losse inkomsten"}`}
        help="Geld dat binnenkomt op je lopende rekening maar geen vast inkomen is: iets tweedehands verkocht, een bijdrage van familie. Geld terug voor een uitgave (Tikkie) is een negatieve uitgave."
        form={<OneOffIncomeForm counterparties={counterparties} today={today} />}
      >
        <OneOffIncomeList incomes={incomes} counterparties={counterparties} today={today} />
      </ListCard>
    </>
  );
}
