import { AddToggle } from "@/components/add-toggle";
import { PieChart } from "@/components/charts";
import { TermijnHeader } from "@/components/pickers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { assignColors, outingLineColorKey, outingSliceColorKey } from "@/lib/colors";
import { isoDay } from "@/lib/finance/dates";
import { outingSpendings, outingsInPeriod } from "@/lib/finance/outing-calendar";
import { looseOutings, outingTermijnen, recurringRows } from "@/lib/finance/outing-overview";
import { CHART_TERMS, outingNights, recurringNames } from "@/lib/finance/outing-trend";
import { outingTrips } from "@/lib/finance/outing-trips";
import { periodRange, selectedPeriod, TERMIJN_PARAM } from "@/lib/finance/period";
import { counted } from "@/lib/finance/spending";
import { termijnSpendings } from "@/lib/finance/spending-overview";
import { money, outingLabel } from "@/lib/format";
import { param, type SearchParams } from "@/lib/url";
import { today as getToday, repository } from "@/server/finance";
import { logger } from "@/server/log";
import type { Metadata } from "next";
import { OutingNightsCard } from "../_components/outing-nights-card";
import { OutingCalendar } from "./_components/outing-calendar";
import { OutingForm } from "./_components/outing-form";
import { LooseOutingsCard } from "./_components/loose-outings-card";
import { OutingList } from "./_components/outing-list";
import { RecurringTable } from "./_components/recurring-table";
import { OutingViewNav, VIEW_PARAM } from "./_components/segment-nav";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Uitjes" };

const log = logger("uitjes");

/**
 * Termijn picker, outing spending of the termijn (pie), the recurring nights of the last termijnen (line chart and
 * table), the termijn's one-off outings and trips, then the agenda or list.
 */
export default async function OutingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const list = param(params, VIEW_PARAM) === "lijst";
  const todayDay = getToday();
  const today = isoDay(todayDay);
  const cycle = await repository.periodCycle();
  const { period, current } = selectedPeriod(cycle, param(params, TERMIJN_PARAM), todayDay);
  const lookups = {
    categories: await repository.listCategories(),
    outings: await repository.listOutings(),
    counterparties: await repository.listCounterparties(),
    pots: await repository.listPots(),
  };
  const allSpendings = await repository.listSpendings();
  const linked = allSpendings.filter((s) => s.outingId !== null);
  const names = recurringNames(lookups.outings);

  // Same buckets and counting rule as Uitgaven → Overzicht: every outing on its own.
  const { overview } = termijnSpendings(linked, lookups, periodRange(period));
  const slices = overview.outings;
  const { outingTotal } = overview;
  // Recurring nights of the selected termijn and the ones before it (chart + table); one-offs and trips in a list.
  const countedLinked = counted(linked, lookups.categories);
  const nights = outingNights(countedLinked, lookups.outings, cycle, period);
  const termijnen = outingTermijnen(linked, lookups, cycle, period, CHART_TERMS);
  const recurring = recurringRows(termijnen);
  const loose = looseOutings(termijnen[0]);
  const looseTrips = new Set(loose.filter((o) => o.kind === "trip").map((o) => o.id));
  const trips = outingTrips(countedLinked, lookups.outings).filter((trip) => looseTrips.has(trip.outingId));
  log.debug("outing charts", {
    lineSeries: nights.series.length,
    recurringRows: recurring.length,
    loose: loose.length,
    trips: trips.length,
  });
  // One palette for the pie, line chart and table: the pie's buckets first, then names only in the chart or table.
  const colors = assignColors([
    ...slices.map(outingSliceColorKey),
    ...nights.series.map((s) => outingLineColorKey(s.name)),
    ...recurring.map((row) => outingLineColorKey(row.name)),
  ]);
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
        <OutingNightsCard
          periods={nights.periods}
          series={nights.series}
          color={(name) => colorOf(outingLineColorKey(name))}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <RecurringTable rows={recurring} color={(name) => colorOf(outingLineColorKey(name))} />
        <LooseOutingsCard outings={loose} trips={trips} categories={lookups.categories} today={todayDay} />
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
