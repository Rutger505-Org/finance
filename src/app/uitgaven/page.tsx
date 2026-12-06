import { PeriodNav } from "@/app/_components/period-nav";
import { MultiLineChart } from "@/components/charts";
import { PieChart } from "@/components/charts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { assignColors } from "@/lib/colors";
import { isoDay } from "@/lib/finance/dates";
import {
  chartPeriods,
  outingTotals,
  periodTotals,
  recurringOutings,
  trendHref,
} from "@/lib/finance/outing-trend";
import { periodHref, periodRange, selectedPeriod } from "@/lib/finance/period";
import { counted, inCountingRange, sum } from "@/lib/finance/spending";
import { spendingOverview } from "@/lib/finance/spending-overview";
import { dateCompact, money, periodLabel } from "@/lib/format";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SpendingList } from "./_components/spending-list";
import { OneOffIncomeList } from "./losse-inkomsten/_components/one-off-income-list";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Uitgaven" };

const cents = (euros: number) => Math.round(euros * 100);

const OTHER_OUTINGS = "Overige uitjes";

const share = (part: number, total: number): string =>
  total > 0 ? `${((part / total) * 100).toFixed(1).replace(".", ",")}%` : "–";

interface Row {
  key: string;
  label: string;
  amount: number;
  color: string;
  href?: string;
  muted?: boolean;
}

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
  };
  const allSpendings = repository.listSpendings();
  // The counting rule: outing spendings count in the termijn of the outing's date (a tikkie after pay day stays with
  // its outing). The list shows the same spendings as the totals, by payment date.
  const spendings = inCountingRange(allSpendings, lookups.outings, range);
  const all = spendings.map((s) => ({ ...s, amount: cents(s.amount) }));
  // Excluded categories count nowhere here, also not in an outing's bucket, so the buckets add up to the total.
  const lines = counted(all, lookups.categories);
  const excludedCount = all.length - lines.length;
  const excludedTotal = sum(all) - sum(lines);
  const incomes = repository.listOneOffIncomes(range);
  const received = sum(incomes.map((income) => ({ amount: cents(income.amount) })));

  // Recurring = a name shared by two or more dated outings over all time, like on Uitjes.
  const totals = outingTotals(allSpendings.filter((s) => s.outingId !== null));
  const recurring = recurringOutings(lookups.outings, totals);
  const overview = spendingOverview(lines, lookups.outings, new Set(recurring.map((g) => g.name)));
  const { total } = overview;

  const categoryName = (id: number | null) =>
    id === null ? "Geen categorie" : (lookups.categories.find((c) => c.id === id)?.name ?? `#${id}`);
  // One palette for everything: the pie's buckets in order, then the chart's recurring outings not in the pie.
  const periods = chartPeriods(cycle, recurring, current);
  const trend = periodTotals(recurring, periods);
  const bucketKeys = [
    ...overview.categories.map((t) => `categorie-${t.id}`),
    ...overview.recurring.map((r) => `uitje-${r.name}`),
    ...(overview.otherOutings.count === 0 ? [] : ["overige-uitjes"]),
  ];
  const colors = assignColors([...bucketKeys, ...trend.map((s) => `uitje-${s.name}`)]);
  const colorOf = (key: string) => colors.get(key)!;

  const categoryRows: Row[] = overview.categories.map((t) => ({
    key: `categorie-${t.id}`,
    label: categoryName(t.id),
    amount: t.amount,
    color: colorOf(`categorie-${t.id}`),
    muted: t.id === null,
  }));
  const recurringRows: Row[] = overview.recurring.map((r) => ({
    key: `uitje-${r.name}`,
    label: r.outings > 1 ? `${r.name} (${r.outings}×)` : r.name,
    amount: r.amount,
    color: colorOf(`uitje-${r.name}`),
    href: trendHref(r.name),
  }));
  const otherRows: Row[] =
    overview.otherOutings.count === 0
      ? []
      : [
          {
            key: "overige-uitjes",
            label: `${OTHER_OUTINGS} (${overview.otherOutings.outings})`,
            amount: overview.otherOutings.amount,
            color: colorOf("overige-uitjes"),
            href: periodHref("/uitgaven/uitjes", period, current),
          },
        ];
  const rows = [...categoryRows, ...recurringRows, ...otherRows];

  const series = trend.map((s) => ({
    key: s.name,
    label: s.name,
    color: colorOf(`uitje-${s.name}`),
    points: s.values.map((value, i) => ({ key: String(i), x: i, value })),
  }));

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="text-xl font-semibold first-letter:uppercase">{periodLabel(period, todayDay)}</h2>
        <PeriodNav path="/uitgaven" cycle={cycle} period={period} current={current} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Uitgegeven: {money(total)}</CardTitle>
          <CardDescription>
            {lines.length} {lines.length === 1 ? "uitgave" : "uitgaven"}: losse uitgaven per categorie, terugkerende
            uitjes en overige uitjes
            {excludedCount > 0 &&
              `; ${excludedCount} in uitgesloten categorieën (${money(excludedTotal)}) ${excludedCount === 1 ? "telt" : "tellen"} niet mee`}
            .
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-start">
            {rows.length > 0 && (
              <PieChart
                title="Uitgaven per categorie en uitje"
                legend={false}
                slices={rows.map((row) => ({
                  key: row.key,
                  label: row.label,
                  value: row.amount,
                  color: row.color,
                }))}
              />
            )}
            <div className="w-full min-w-0 space-y-4 sm:flex-1">
              {rows.length === 0 && <p className="text-muted-foreground text-sm">Nog geen uitgaven.</p>}
              <BucketGroup title="Categorieën" rows={categoryRows} total={total} />
              <BucketGroup title="Terugkerende uitjes" rows={recurringRows} total={total} />
              <BucketGroup title={OTHER_OUTINGS} rows={otherRows} total={total} />
              <dl className="space-y-1 border-t pt-3 text-sm tabular-nums">
                <AmountLine label="Uitgegeven" amount={money(total)} />
                <AmountLine label="Losse inkomsten" amount={`− ${money(received)}`} />
                <AmountLine label="Netto" amount={money(total - received)} strong />
              </dl>
            </div>
          </div>
        </CardContent>
      </Card>

      {periods.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Terugkerende uitjes per termijn</CardTitle>
            <CardDescription>
              Totaal per termijn van elk terugkerend uitje, de laatste{" "}
              {periods.length === 1 ? "termijn" : `${periods.length} termijnen`}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <MultiLineChart
              title="Terugkerende uitjes per termijn"
              series={series}
              xDomain={periods.length > 1 ? [0, periods.length - 1] : undefined}
              xLabel={(i) => dateCompact(periods[i].start)}
              pointLabel={(i) => periodLabel(periods[i], todayDay)}
            />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Losse inkomsten: {money(received)}</CardTitle>
          <CardDescription>
            Geld dat binnenkwam, los van de uitgaven; telt alleen mee in netto. Toevoegen bij{" "}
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

function BucketGroup({ title, rows, total }: { title: string; rows: Row[]; total: number }) {
  if (rows.length === 0) return null;
  return (
    <section>
      <h3 className="text-muted-foreground mb-1 text-xs font-medium">{title}</h3>
      <ul className="divide-y text-sm tabular-nums">
        {rows.map((row) => {
          const label: ReactNode = (
            <>
              <span className="size-3 shrink-0 rounded-sm" style={{ backgroundColor: row.color }} />
              <span className={row.muted ? "text-muted-foreground truncate" : "truncate"}>{row.label}</span>
            </>
          );
          return (
            <li key={row.key} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 py-1.5">
              {row.href ? (
                <Link href={row.href} className="flex min-w-0 items-center gap-2 hover:underline">
                  {label}
                </Link>
              ) : (
                <span className="flex min-w-0 items-center gap-2">{label}</span>
              )}
              <span className="text-muted-foreground w-14 text-right">{share(row.amount, total)}</span>
              <span className="w-24 text-right font-medium">{money(row.amount)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function AmountLine({ label, amount, strong }: { label: string; amount: string; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between gap-4 font-semibold" : "flex justify-between gap-4"}>
      <dt>{label}</dt>
      <dd>{amount}</dd>
    </div>
  );
}
