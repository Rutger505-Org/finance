import { AddToggle } from "@/components/add-toggle";
import { MultiLineChart, PieChart } from "@/components/charts";
import { TermijnHeader } from "@/components/pickers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { assignColors } from "@/lib/colors";
import { isoDay } from "@/lib/finance/dates";
import { outingSpendings, outingsInPeriod } from "@/lib/finance/outing-calendar";
import { chartPeriods, outingSpendingGroups, periodTotals, recurringNames } from "@/lib/finance/outing-trend";
import { periodRange, selectedPeriod, TERMIJN_PARAM } from "@/lib/finance/period";
import { counted } from "@/lib/finance/spending";
import { termijnSpendings } from "@/lib/finance/spending-overview";
import { dateCompact, money, periodLabel } from "@/lib/format";
import { param, type SearchParams } from "@/lib/url";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import { OutingCalendar } from "./_components/outing-calendar";
import { OutingForm } from "./_components/outing-form";
import { OutingList } from "./_components/outing-list";
import { OutingViewNav, VIEW_PARAM } from "./_components/segment-nav";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Uitjes" };

const OTHER_OUTINGS = "Overige uitjes";

const colorKey = (name: string) => (name === OTHER_OUTINGS ? "overige-uitjes" : `uitje-${name}`);

/** Termijn picker, outing spending of the termijn (pie) and per termijn (lines), then the agenda or list. */
export default async function OutingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const list = param(params, VIEW_PARAM) === "lijst";
  const todayDay = getToday();
  const today = isoDay(todayDay);
  const cycle = repository.periodCycle();
  const { period, current } = selectedPeriod(cycle, param(params, TERMIJN_PARAM), todayDay);
  const lookups = {
    categories: repository.listCategories(),
    outings: repository.listOutings(),
    counterparties: repository.listCounterparties(),
    pots: repository.listPots(),
  };
  const allSpendings = repository.listSpendings();
  const linked = allSpendings.filter((s) => s.outingId !== null);
  const names = recurringNames(lookups.outings);

  // Same buckets and counting rule as Uitgaven → Overzicht: each recurring outing, the other outings together.
  const { overview } = termijnSpendings(linked, lookups, periodRange(period), names);
  const slices = [
    ...overview.recurring.map((r) => ({ name: r.name, amount: r.amount })),
    ...(overview.otherOutings.count === 0 ? [] : [{ name: OTHER_OUTINGS, amount: overview.otherOutings.amount }]),
  ];
  const outingTotal = slices.reduce((sum, slice) => sum + slice.amount, 0);
  const groups = outingSpendingGroups(counted(linked, lookups.categories), lookups.outings, names, OTHER_OUTINGS);
  const periods = chartPeriods(cycle, groups, current);
  const trend = periodTotals(groups, periods);
  // One palette for both charts: the pie's buckets first, then names only in the line chart.
  const colors = assignColors([...slices.map((s) => colorKey(s.name)), ...trend.map((s) => colorKey(s.name))]);
  const colorOf = (name: string) => colors.get(colorKey(name))!;

  return (
    <>
      <TermijnHeader cycle={cycle} period={period} current={current} today={todayDay} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Uitjes: {money(outingTotal)}</CardTitle>
            <CardDescription>
              Deze termijn per terugkerend uitje en de overige samen, op de datum van het uitje; zonder uitgesloten
              categorieën.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {slices.length === 0 ? (
              <p className="text-muted-foreground text-sm">Geen uitgaven aan uitjes deze termijn.</p>
            ) : (
              <PieChart
                title="Uitjes deze termijn"
                slices={slices.map((s) => ({ key: colorKey(s.name), label: s.name, value: s.amount, color: colorOf(s.name) }))}
              />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Per termijn</CardTitle>
            <CardDescription>
              {periods.length === 0
                ? "Nog geen uitgaven aan uitjes."
                : `Elk terugkerend uitje en de overige samen, de laatste ${periods.length === 1 ? "termijn" : `${periods.length} termijnen`}.`}
            </CardDescription>
          </CardHeader>
          {periods.length > 0 && (
            <CardContent>
              <MultiLineChart
                title="Uitjes per termijn"
                series={trend.map((s) => ({
                  key: colorKey(s.name),
                  label: s.name,
                  color: colorOf(s.name),
                  points: s.values.map((value, i) => ({ key: String(i), x: i, value })),
                }))}
                xDomain={periods.length > 1 ? [0, periods.length - 1] : undefined}
                xLabel={(i) => dateCompact(periods[i].start)}
                pointLabel={(i) => periodLabel(periods[i], todayDay)}
              />
            </CardContent>
          )}
        </Card>
      </div>

      <AddToggle
        title="Nieuw uitje"
        form={<OutingForm />}
        toolbar={<OutingViewNav active={list ? "lijst" : "agenda"} />}
      />

      {list ? (
        <OutingList
          outings={outingsInPeriod(lookups.outings, linked, period)}
          lookups={lookups}
          linked={linked}
          recurringNames={names}
          today={today}
        />
      ) : (
        <OutingCalendar
          period={period}
          today={todayDay}
          outings={lookups.outings.map((o) => ({
            id: o.id,
            name: o.name,
            date: o.date,
            endDate: o.endDate,
            spendings: outingSpendings(linked.filter((s) => s.outingId === o.id)),
          }))}
        />
      )}
    </>
  );
}
