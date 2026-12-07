import { PieChart, TermijnChart } from "@/components/charts";
import { TermijnHeader } from "@/components/pickers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { assignColors } from "@/lib/colors";
import { isoDay } from "@/lib/finance/dates";
import { chartPeriods, outingSpendingGroups, periodTotals, recurringNames, trendHref } from "@/lib/finance/outing-trend";
import { periodHref, periodRange, selectedPeriod, TERMIJN_PARAM } from "@/lib/finance/period";
import { counted, sum } from "@/lib/finance/spending";
import { termijnSpendings } from "@/lib/finance/spending-overview";
import { lastTerms, money } from "@/lib/format";
import { param, type SearchParams } from "@/lib/url";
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

export default async function SpendingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const todayDay = getToday();
  const today = isoDay(todayDay);
  const cycle = repository.periodCycle();
  const { period, current } = selectedPeriod(cycle, param(params, TERMIJN_PARAM), todayDay);
  const range = periodRange(period);
  const lookups = {
    categories: repository.listCategories(),
    outings: repository.listOutings(),
    counterparties: repository.listCounterparties(),
    pots: repository.listPots(),
  };
  const allSpendings = repository.listSpendings();
  // Recurring = a name shared by two or more dated outings over all time, like on Uitjes.
  const names = recurringNames(lookups.outings);
  // The counting rule (outing spendings in the termijn of the outing's date); excluded categories and pot spendings
  // out of the buckets, so they add up to the total; the list shows the same spendings as the totals, by payment date.
  const { spendings, lines, excluded, fromPots, overview } = termijnSpendings(allSpendings, lookups, range, names);
  const incomes = repository.listOneOffIncomes(range);
  const received = sum(incomes.map((income) => ({ amount: cents(income.amount) })));
  const { total, outingTotal } = overview;

  const categoryName = (id: number | null) =>
    id === null ? "Geen categorie" : (lookups.categories.find((c) => c.id === id)?.name ?? `#${id}`);
  // One palette for everything: the pies' buckets in order, then the chart's recurring outings not in a pie.
  const groups = outingSpendingGroups(counted(allSpendings, lookups.categories), lookups.outings, names, OTHER_OUTINGS)
    .filter((group) => names.has(group.name));
  const periods = chartPeriods(cycle, groups, current);
  const trend = periodTotals(groups, periods);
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
  const outingRows = [...recurringRows, ...otherRows];

  return (
    <>
      <TermijnHeader cycle={cycle} period={period} current={current} today={todayDay} />

      <Card>
        <CardHeader>
          <CardTitle>Uitgegeven: {money(total)}</CardTitle>
          <CardDescription>
            {lines.length} {lines.length === 1 ? "uitgave" : "uitgaven"}, per categorie (uitjes inbegrepen) en wat
            daarvan naar uitjes ging; uitjes tellen in de termijn van hun datum
            {excluded.count > 0 &&
              `; ${excluded.count} in uitgesloten categorieën (${money(excluded.amount)}) ${excluded.count === 1 ? "telt" : "tellen"} niet mee`}
            {fromPots.count > 0 &&
              `; ${fromPots.count} uit potjes (${money(fromPots.amount)}) ${fromPots.count === 1 ? "telt" : "tellen"} niet mee`}
            .
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-8 md:grid-cols-2">
            <PieSection
              title={`Per categorie: ${money(total)}`}
              empty="Nog geen uitgaven."
              rows={categoryRows}
              total={total}
            />
            <PieSection
              title={`Per uitje: ${money(outingTotal)}`}
              empty="Geen uitgaven aan uitjes deze termijn."
              rows={outingRows}
              total={outingTotal}
            />
          </div>
          <dl className="space-y-1 border-t pt-3 text-sm tabular-nums">
            <AmountLine label="Uitgegeven" amount={money(total)} />
            <AmountLine label="Losse inkomsten" amount={`− ${money(received)}`} />
            <AmountLine label="Netto" amount={money(total - received)} strong />
          </dl>
        </CardContent>
      </Card>

      {periods.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Terugkerende uitjes per termijn</CardTitle>
            <CardDescription>
              Totaal per termijn van elk terugkerend uitje, {lastTerms(periods.length)}; logaritmische schaal.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TermijnChart
              title="Terugkerende uitjes per termijn"
              periods={periods}
              today={todayDay}
              logScale
              series={trend.map((s) => ({
                key: s.name,
                label: s.name,
                color: colorOf(`uitje-${s.name}`),
                values: s.values,
              }))}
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

/** One pie (`rows` as slices, their own colors) with its rows below: share of `total` and amount. */
function PieSection({ title, empty, rows, total }: { title: string; empty: string; rows: Row[]; total: number }) {
  return (
    <section className="flex min-w-0 flex-col items-center gap-4">
      <h3 className="self-start text-sm font-medium">{title}</h3>
      {total > 0 && (
        <PieChart
          title={title}
          legend={false}
          slices={rows.map((row) => ({ key: row.key, label: row.label, value: row.amount, color: row.color }))}
        />
      )}
      {rows.length === 0 ? (
        <p className="text-muted-foreground self-start text-sm">{empty}</p>
      ) : (
        <BucketList rows={rows} total={total} />
      )}
    </section>
  );
}

function BucketList({ rows, total }: { rows: Row[]; total: number }) {
  return (
    <ul className="w-full divide-y text-sm tabular-nums">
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
