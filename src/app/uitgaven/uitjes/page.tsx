import { AddToggle } from "@/components/add-toggle";
import { isoDay } from "@/lib/finance/dates";
import { outingSpendings } from "@/lib/finance/outing-calendar";
import { outingTotals, recurringOutings } from "@/lib/finance/outing-trend";
import { selectedPeriod } from "@/lib/finance/period";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import { OutingCalendar } from "./_components/outing-calendar";
import { OutingForm } from "./_components/outing-form";
import { OutingList } from "./_components/outing-list";
import { OutingViewNav } from "./_components/segment-nav";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Uitjes" };

export default async function OutingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { termijn, weergave } = await searchParams;
  const list = weergave === "lijst";
  const todayDay = getToday();
  const today = isoDay(todayDay);
  const cycle = repository.periodCycle();
  const { period, current } = selectedPeriod(cycle, termijn, todayDay);
  const lookups = {
    categories: repository.listCategories(),
    outings: repository.listOutings(),
    counterparties: repository.listCounterparties(),
    pots: repository.listPots(),
  };
  const linked = repository.listSpendings().filter((s) => s.outingId !== null);
  const totals = outingTotals(linked);
  const recurring = recurringOutings(lookups.outings, totals);

  return (
    <>
      <p className="text-muted-foreground">
        Feestjes en avonden uit, met alles wat erbij hoort: ook het ticket van maanden ervoor.
      </p>

      <AddToggle
        title="Nieuw uitje"
        form={<OutingForm />}
        toolbar={<OutingViewNav active={list ? "lijst" : "agenda"} />}
      />

      {list ? (
        <OutingList
          lookups={lookups}
          linked={linked}
          recurringNames={new Set(recurring.map((g) => g.name))}
          today={today}
        />
      ) : (
        <OutingCalendar
          cycle={cycle}
          period={period}
          current={current}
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
