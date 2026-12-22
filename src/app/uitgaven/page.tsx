import { CategoryPeriodCard } from "./_components/category-period-card";
import { FactsCard } from "./_components/facts-card";
import { OutingsCard } from "./_components/outings-card";
import { WeeklyCard } from "./_components/weekly-card";
import { PieChart } from "@/components/charts";
import { TermijnHeader } from "@/components/pickers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { assignColors, outingSliceColorKey } from "@/lib/colors";
import { dayFromYMD, isoDay, parseDay, toYMD, type Day } from "@/lib/finance/dates";
import {
  busiestWeekday,
  categoryComparisons,
  daysSinceLastSpending,
  lastOutings,
  mostExpensiveDay,
  mostExpensiveOuting,
  mostVisitedCounterparty,
  toInsightSpending,
  weekdayNames,
  weeklyTotals,
  type InsightSpending,
} from "@/lib/finance/insights";
import { outingTotals, recurringOutings, trendStats } from "@/lib/finance/outing-trend";
import { outingHref } from "@/lib/finance/outing-calendar";
import { outingKindTotals, outingTermijnen } from "@/lib/finance/outing-overview";
import { periodHref, periodRange, selectedPeriod, shiftPeriod, TERMIJN_PARAM } from "@/lib/finance/period";
import { counted, outingDates, sum } from "@/lib/finance/spending";
import { termijnSpendings } from "@/lib/finance/spending-overview";
import { dateLong, money, outingLabel } from "@/lib/format";
import {
  CATEGORY_PARAM,
  filterSpendings,
  hasSpendingFilter,
  NONE,
  parseSpendingFilter,
  type SpendingListFilter,
} from "@/lib/spending-filter";
import { EDIT_PARAM, param, withParams, type SearchParams } from "@/lib/url";
import { today as getToday, repository } from "@/server/finance";
import { logger } from "@/server/log";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { WithoutPotWarning } from "@/app/_components/without-pot-warning";
import { OutingKindsCard } from "./_components/outing-kinds-card";
import { SpendingList } from "./_components/spending-list";
import { OneOffIncomeList } from "./losse-inkomsten/_components/one-off-income-list";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Uitgaven" };

const log = logger("uitgaven");

const cents = (euros: number) => Math.round(euros * 100);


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
  // The counting rule (outing spendings in the termijn of the outing's date); excluded categories out of the buckets,
  // so they add up to the total; the list shows the same spendings as the totals, by payment date.
  const { spendings, lines, excluded, overview } = termijnSpendings(allSpendings, lookups, range);
  const incomes = repository.listOneOffIncomes(range);
  const received = sum(incomes.map((income) => ({ amount: cents(income.amount) })));
  const { total, outingTotal } = overview;
  const editId = Number(param(params, EDIT_PARAM)) || undefined;
  const filter = parseSpendingFilter((name) => param(params, name));
  const termijnParam = period.start === current.start ? null : isoDay(period.start);
  const listHref = (changes: Record<string, string> = {}) =>
    `${withParams("/uitgaven", "", { [TERMIJN_PARAM]: termijnParam, ...changes })}#lijst`;
  const listTitle = filterTitle(filter, lookups);

  // Comparison with earlier termijnen (through today while it's running), per week, outings and fun facts.
  const isCurrent = period.start === current.start;
  const insight = counted(allSpendings, lookups.categories)
    .map((s) => toInsightSpending(s, outingDates(lookups.outings)))
    .filter((s) => s.day <= todayDay);
  const asOf = Math.max(period.start, Math.min(todayDay, period.end));

  const categoryName = (id: number | null) =>
    id === null ? "Geen categorie" : (lookups.categories.find((c) => c.id === id)?.name ?? `#${id}`);
  // Outing spending per kind, against the termijn before (same buckets as the outing pie).
  const [outingsNow, outingsBefore] = outingTermijnen(allSpendings, lookups, cycle, period, 2);
  const kindTotals = outingKindTotals(outingsNow, outingsBefore);
  log.debug("outing kinds", {
    termijn: range.from,
    counts: Object.fromEntries(kindTotals.map((t) => [t.kind, t.count])),
  });
  // One palette for both pies: their slices in order.
  const colors = assignColors([
    ...overview.categories.map((t) => `categorie-${t.id}`),
    ...overview.outings.map(outingSliceColorKey),
  ]);
  const colorOf = (key: string) => colors.get(key)!;

  const categoryRows: Row[] = overview.categories.map((t) => ({
    key: `categorie-${t.id}`,
    label: categoryName(t.id),
    amount: t.amount,
    color: colorOf(`categorie-${t.id}`),
    href: listHref({ [CATEGORY_PARAM]: t.id === null ? NONE : String(t.id) }),
    muted: t.id === null,
  }));
  const outingRows: Row[] = overview.outings.map((o) => ({
    key: outingSliceColorKey(o),
    label: outingLabel(o),
    amount: o.amount,
    color: colorOf(outingSliceColorKey(o)),
    href: o.known ? outingHref(o.id) : undefined,
    muted: !o.known,
  }));

  return (
    <>
      <TermijnHeader cycle={cycle} period={period} current={current} today={todayDay} />

      <WithoutPotWarning />

      <Card>
        <CardHeader>
          <CardTitle>Uitgegeven: {money(total)}</CardTitle>
          <CardDescription>
            {lines.length} {lines.length === 1 ? "uitgave" : "uitgaven"}, per categorie (uitjes inbegrepen) en wat
            daarvan naar uitjes ging; uitjes tellen in de termijn van hun datum
            {excluded.count > 0 &&
              `; ${excluded.count} in uitgesloten categorieën (${money(excluded.amount)}) ${excluded.count === 1 ? "telt" : "tellen"} niet mee`}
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

      <div className="grid gap-6 md:grid-cols-2">
        <CategoryPeriodCard
          isCurrent={isCurrent}
          categories={categoryComparisons(insight, period, shiftPeriod(cycle, period, -1), asOf, shiftPeriod(cycle, period, -2)).map(
            ({ id, comparison }) => ({ key: id === null ? "none" : String(id), name: categoryName(id), comparison }),
          )}
        />
        <WeeklyCard weeks={weeklyTotals(insight, asOf)} isCurrent={isCurrent} />
      </div>

      <OutingKindsCard totals={kindTotals} href={periodHref("/uitgaven/uitjes", period, current)} />

      <div className="grid gap-6 md:grid-cols-2">
        <OutingsCard {...outingsSummary(lookups.outings, allSpendings, asOf)} />
        <FactsCard facts={facts(insight, todayDay, nameOf(lookups.counterparties, "Onbekend"))} />
      </div>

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

      <SpendingList
        spendings={filterSpendings(spendings, filter)}
        lookups={lookups}
        today={today}
        editId={editId}
        title={listTitle}
        clearHref={hasSpendingFilter(filter) ? listHref() : undefined}
      />
    </>
  );
}

const nameOf = (list: { id: number; name: string }[], none: string) => (id: number | null) =>
  id === null ? none : (list.find((item) => item.id === id)?.name ?? `#${id}`);

/** "Uitgaven: Boodschappen · Aboe" for a filtered list. */
function filterTitle(
  filter: SpendingListFilter,
  lookups: Record<"categories" | "counterparties" | "pots", { id: number; name: string }[]>,
): string {
  const parts = [
    filter.categoryId !== undefined && nameOf(lookups.categories, "Geen categorie")(filter.categoryId),
    filter.counterpartyId !== undefined && nameOf(lookups.counterparties, "Geen tegenrekening")(filter.counterpartyId),
    filter.potId !== undefined && nameOf(lookups.pots, "Geen potje")(filter.potId),
  ].filter(Boolean);
  return parts.length ? `Uitgaven: ${parts.join(" · ")}` : "Alle uitgaven";
}

function outingsSummary(
  outings: ReturnType<typeof repository.listOutings>,
  raw: { outingId: number | null; amount: number }[],
  today: Day,
) {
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
