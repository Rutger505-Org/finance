import { PeriodNav } from "@/app/_components/period-nav";
import { PieChart } from "@/components/pie-chart";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isoDay } from "@/lib/finance/dates";
import { periodHref, periodRange, selectedPeriod } from "@/lib/finance/period";
import { counted, outingLinesInRange, potTotals, sum, totalsBy } from "@/lib/finance/spending";
import { money, periodLabel } from "@/lib/format";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import Link from "next/link";
import { OneOffIncomeList } from "./losse-inkomsten/_components/one-off-income-list";
import { SpendingList } from "./_components/spending-list";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Uitgaven" };

const cents = (euros: number) => Math.round(euros * 100);

export default async function SpendingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { termijn } = await searchParams;
  const todayDay = getToday();
  const today = isoDay(todayDay);
  const cycle = repository.periodCycle();
  const { period, current } = selectedPeriod(cycle, termijn, todayDay);
  const range = periodRange(period);
  const lookups = {
    categories: repository.listCategories(),
    outings: repository.listOutings(),
    counterparties: repository.listCounterparties(),
    pots: repository.listPots(),
  };
  const spendings = repository.listSpendings(range);
  const all = spendings.map((s) => ({ ...s, amount: cents(s.amount) }));
  // Excluded categories don't count in the totals and the chart; per outing keeps every spending, like Uitjes.
  const lines = counted(all, lookups.categories);
  const total = sum(lines);
  const fromPots = potTotals(all);
  const excludedCount = all.length - lines.length - fromPots.count;
  const excludedTotal = sum(all) - total - fromPots.amount;
  const incomes = repository.listOneOffIncomes(range);
  const received = sum(incomes.map((income) => ({ amount: cents(income.amount) })));
  const name = (list: { id: number; name: string }[], id: number | null, none: string) =>
    id === null ? none : (list.find((item) => item.id === id)?.name ?? `#${id}`);
  const perCategory = totalsBy(lines, "categoryId");
  // Per outing goes by the outing's date, so a tikkie paid after pay day stays with its outing.
  const outingLines = outingLinesInRange(
    repository.listSpendings().map((s) => ({ ...s, amount: cents(s.amount) })),
    lookups.outings,
    range,
  );
  const perOuting = totalsBy(outingLines, "outingId");

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="text-xl font-semibold first-letter:uppercase">{periodLabel(period, todayDay)}</h2>
        <PeriodNav path="/uitgaven" cycle={cycle} period={period} current={current} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Totaal: {money(total)}</CardTitle>
            <CardDescription>
              {lines.length} {lines.length === 1 ? "uitgave" : "uitgaven"} per
              categorie
              {excludedCount > 0 &&
                `; ${excludedCount} in uitgesloten categorieën (${money(excludedTotal)}) ${excludedCount === 1 ? "telt" : "tellen"} niet mee`}
              {fromPots.count > 0 &&
                `; ${fromPots.count} uit potjes (${money(fromPots.amount)}) ${fromPots.count === 1 ? "telt" : "tellen"} niet mee`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PieChart
              title="Uitgaven per categorie"
              slices={perCategory.map((t) => ({
                key: String(t.id),
                label: name(lookups.categories, t.id, "Geen categorie"),
                value: t.amount,
              }))}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Per uitje</CardTitle>
            <CardDescription>
              Uitjes van deze termijn, ook wat later is betaald of terugkwam. Totalen over alle termijnen staan bij{" "}
              <Link href="/uitgaven/uitjes" className="underline">
                Uitjes
              </Link>
              .
            </CardDescription>
          </CardHeader>
          <CardContent>
            {perOuting.length === 0 ? (
              <p className="text-muted-foreground text-sm">Nog niets.</p>
            ) : (
              <ul className="divide-y text-sm tabular-nums">
                {perOuting.map((t) => (
                  <li key={String(t.id)} className="flex justify-between gap-4 py-2">
                    <span className={t.id === null ? "text-muted-foreground" : "font-medium"}>
                      {name(lookups.outings, t.id, "Geen uitje")}
                    </span>
                    <span>{money(t.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Netto: {money(total - received)}</CardTitle>
          <CardDescription>
            Uitgegeven {money(total)} − losse inkomsten {money(received)}. Losse inkomsten tellen niet mee in de
            totalen hierboven; toevoegen bij{" "}
            <Link href={periodHref("/uitgaven/losse-inkomsten", period, current)} className="underline">
              Losse inkomsten
            </Link>
            .
          </CardDescription>
        </CardHeader>
        <CardContent>
          <OneOffIncomeList incomes={incomes} counterparties={lookups.counterparties} today={today} />
        </CardContent>
      </Card>

      <SpendingList spendings={spendings} lookups={lookups} today={today} />
    </>
  );
}
