import { PeriodNav } from "@/app/_components/period-nav";
import { ListCard } from "@/components/add-toggle";
import { isoDay } from "@/lib/finance/dates";
import { periodRange, selectedPeriod } from "@/lib/finance/period";
import { moneyEuros, periodLabel } from "@/lib/format";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import { OneOffIncomeForm } from "./_components/one-off-income-form";
import { OneOffIncomeList } from "./_components/one-off-income-list";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Losse inkomsten" };

export default async function OneOffIncomesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { termijn } = await searchParams;
  const todayDay = getToday();
  const today = isoDay(todayDay);
  const cycle = repository.periodCycle();
  const { period, current } = selectedPeriod(cycle, termijn, todayDay);
  const counterparties = repository.listCounterparties();
  const incomes = repository.listOneOffIncomes(periodRange(period));
  const total = incomes.reduce((sum, income) => sum + income.amount, 0);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="text-xl font-semibold first-letter:uppercase">{periodLabel(period, todayDay)}</h2>
        <PeriodNav path="/uitgaven/losse-inkomsten" cycle={cycle} period={period} current={current} />
      </div>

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
