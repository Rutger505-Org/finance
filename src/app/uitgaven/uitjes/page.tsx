import { AddToggle } from "@/components/add-toggle";
import { PieChart, TermijnChart } from "@/components/charts";
import { TermijnHeader } from "@/components/pickers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { assignColors, outingLineColorKey, outingSliceColorKey } from "@/lib/colors";
import { isoDay } from "@/lib/finance/dates";
import { outingSpendings, outingsInPeriod } from "@/lib/finance/outing-calendar";
import {
  CHART_TERMS,
  chartPeriods,
  OTHER_OUTINGS,
  outingSpendingGroups,
  periodTotals,
  recurringNames,
} from "@/lib/finance/outing-trend";
import { periodRange, selectedPeriod, TERMIJN_PARAM } from "@/lib/finance/period";
import { counted } from "@/lib/finance/spending";
import { termijnSpendings } from "@/lib/finance/spending-overview";
import { lastTerms, money, outingLabel } from "@/lib/format";
import { param, type SearchParams } from "@/lib/url";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import { OutingCalendar } from "./_components/outing-calendar";
import { OutingForm } from "./_components/outing-form";
import { OutingList } from "./_components/outing-list";
import { OutingViewNav, VIEW_PARAM } from "./_components/segment-nav";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Uitjes" };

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

  // Same buckets and counting rule as Uitgaven → Overzicht: every outing on its own.
  const { overview } = termijnSpendings(linked, lookups, periodRange(period));
  const slices = overview.outings;
  const { outingTotal } = overview;
  const groups = outingSpendingGroups(counted(linked, lookups.categories), lookups.outings, names, OTHER_OUTINGS);
  const periods = chartPeriods(cycle, groups, current);
  const trend = periodTotals(groups, periods);
  // One palette for both charts: the pie's buckets first, then names only in the line chart.
  const colors = assignColors([...slices.map(outingSliceColorKey), ...trend.map((s) => outingLineColorKey(s.name))]);
  const colorOf = (key: string) => colors.get(key)!;

  return (
    <>
      <TermijnHeader cycle={cycle} period={period} current={current} today={todayDay} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Uitjes: {money(outingTotal)}</CardTitle>
            <CardDescription>
              Deze termijn per uitje, op de datum van het uitje; zonder uitgesloten
              categorieën.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {slices.length === 0 ? (
              <p className="text-muted-foreground text-sm">Geen uitgaven aan uitjes deze termijn.</p>
            ) : (
              <PieChart
                title="Uitjes deze termijn"
                slices={slices.map((s) => ({
                  key: outingSliceColorKey(s),
                  label: outingLabel(s),
                  value: s.amount,
                  color: colorOf(outingSliceColorKey(s)),
                }))}
              />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Uitjes per termijn</CardTitle>
            <CardDescription>
              {periods.length === 0
                ? `Geen uitgaven aan uitjes in ${lastTerms(CHART_TERMS)}.`
                : `Elk terugkerend uitje en de overige samen, ${lastTerms(periods.length)}; logaritmische schaal, zodat kleine uitjes leesbaar blijven.`}
            </CardDescription>
          </CardHeader>
          {periods.length > 0 && (
            <CardContent>
              <TermijnChart
                title="Uitjes per termijn"
                periods={periods}
                today={todayDay}
                logScale
                series={trend.map((s) => ({
                  key: outingLineColorKey(s.name),
                  label: s.name,
                  color: colorOf(outingLineColorKey(s.name)),
                  values: s.values,
                }))}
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
