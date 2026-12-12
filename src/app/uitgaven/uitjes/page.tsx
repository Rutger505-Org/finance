import { AddToggle } from "@/components/add-toggle";
import { PieChart } from "@/components/charts";
import { TermijnHeader } from "@/components/pickers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { assignColors, outingLineColorKey, outingSliceColorKey } from "@/lib/colors";
import { isoDay } from "@/lib/finance/dates";
import { outingSpendings, outingsInPeriod } from "@/lib/finance/outing-calendar";
import { outingNights, recurringNames } from "@/lib/finance/outing-trend";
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
import { TripsCard } from "../_components/trips-card";
import { OutingCalendar } from "./_components/outing-calendar";
import { OutingForm } from "./_components/outing-form";
import { OutingList } from "./_components/outing-list";
import { OutingViewNav, VIEW_PARAM } from "./_components/segment-nav";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Uitjes" };

const log = logger("uitjes");

/**
 * Termijn picker, outing spending of the termijn (pie), each single-day outing of the last termijnen (one line chart) and
 * every trip (chart + list), then the agenda or list.
 */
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
  // Trips stay out of the lines (their totals flatten them) and get their own card.
  const countedLinked = counted(linked, lookups.categories);
  const nights = outingNights(countedLinked, lookups.outings, cycle, current);
  const trips = outingTrips(countedLinked, lookups.outings);
  log.debug("outing charts", { lineSeries: nights.series.length, trips: trips.length });
  // One palette for both charts: the pie's buckets first, then names only in the line chart.
  const colors = assignColors([...slices.map(outingSliceColorKey), ...nights.series.map((s) => outingLineColorKey(s.name))]);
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
          kind="recurring"
          periods={nights.periods}
          series={nights.series}
          color={(name) => colorOf(outingLineColorKey(name))}
        />
      </div>

      <OutingNightsCard
        kind="other"
        periods={nights.periods}
        series={nights.series}
        color={(name) => colorOf(outingLineColorKey(name))}
      />

      <TripsCard trips={trips} categories={lookups.categories} today={todayDay} />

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
