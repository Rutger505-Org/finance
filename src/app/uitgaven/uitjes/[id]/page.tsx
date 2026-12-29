import { SpendingList } from "@/app/uitgaven/_components/spending-list";
import { PieChart } from "@/components/charts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isoDay, parseDay } from "@/lib/finance/dates";
import { periodAt, TERMIJN_PARAM } from "@/lib/finance/period";
import { outingTotals, recurringOutings, trendHref, trendStats } from "@/lib/finance/outing-trend";
import { sum, totalsBy } from "@/lib/finance/spending";
import { money } from "@/lib/format";
import { withParams } from "@/lib/url";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DayTotals, outingWhen } from "../_components/outing-days";
import { OutingActions } from "../_components/outing-form";
import { VIEW_PARAM } from "../_components/segment-nav";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const cents = (euros: number) => Math.round(euros * 100);

const findOuting = async (params: Props["params"]) => {
  const { id } = await params;
  return /^\d+$/.test(id) ? (await repository.listOutings()).find((o) => o.id === Number(id)) : undefined;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const outing = await findOuting(params);
  return { title: outing?.name ?? "Uitje" };
}

export default async function OutingPage({ params, searchParams }: Props) {
  const outing = await findOuting(params);
  if (!outing) notFound();
  const { terug } = await searchParams;
  const todayDay = getToday();
  const today = isoDay(todayDay);

  const lookups = {
    categories: await repository.listCategories(),
    outings: await repository.listOutings(),
    counterparties: await repository.listCounterparties(),
    pots: await repository.listPots(),
  };
  const spendings = await repository.listSpendings({ outingId: outing.id });
  const lines = spendings.map((s) => ({ ...s, amount: cents(s.amount) }));
  const total = sum(lines);

  const group = recurringOutings(
    lookups.outings,
    outingTotals((await repository.listSpendings()).filter((s) => s.outingId !== null)),
  ).find((g) => g.points.some((p) => p.outingId === outing.id));
  const average = group && trendStats(group.points)!.average;
  const difference = average === undefined ? 0 : total - average;

  // Back to the termijn the outing starts in, in the view it came from.
  const cycle = await repository.periodCycle();
  const termijn = outing.date === null ? null : periodAt(cycle, parseDay(outing.date)).start;
  const termijnParam = termijn === null || termijn === periodAt(cycle, todayDay).start ? null : isoDay(termijn);
  const back =
    terug === "lijst"
      ? { href: withParams("/uitgaven/uitjes", "", { [TERMIJN_PARAM]: termijnParam, [VIEW_PARAM]: "lijst" }), label: "← Lijst" }
      : { href: withParams("/uitgaven/uitjes", "", { [TERMIJN_PARAM]: termijnParam }), label: "← Agenda" };
  const categoryName = (id: number | null) =>
    id === null ? "Geen categorie" : (lookups.categories.find((c) => c.id === id)?.name ?? `#${id}`);

  return (
    <>
      <Link href={back.href} className="text-sm underline">
        {back.label}
      </Link>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0">
          <div className="space-y-1">
            <CardTitle className="text-xl">{outing.name}</CardTitle>
            <CardDescription className="first-letter:uppercase">
              {outingWhen(outing) ?? "Geen datum"}
            </CardDescription>
            {outing.note && <p className="text-sm">{outing.note}</p>}
          </div>
          <div className="text-right">
            <p className="text-3xl font-semibold tabular-nums">{money(total)}</p>
            <p className="text-muted-foreground text-sm">
              {spendings.length} {spendings.length === 1 ? "uitgave" : "uitgaven"}
            </p>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {lines.length > 0 && (
            <PieChart
              title={`Uitgaven per categorie van ${outing.name}`}
              slices={totalsBy(lines, "categoryId").map((t) => ({
                key: String(t.id),
                label: categoryName(t.id),
                value: t.amount,
              }))}
            />
          )}
          {group && average !== undefined && (
            <p className="text-sm">
              {difference === 0
                ? "Precies gemiddeld"
                : `${money(Math.abs(difference))} ${difference > 0 ? "duurder" : "goedkoper"} dan gemiddeld`}{" "}
              <span className="text-muted-foreground">
                ({money(average)} over {group.points.length} keer)
              </span>{" "}
              ·{" "}
              <Link href={trendHref(outing.name)} className="underline">
                Verloop
              </Link>
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Uitgaven</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <DayTotals outing={outing} spendings={spendings} />
          {spendings.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nog geen uitgaven bij dit uitje.</p>
          ) : (
            <SpendingList spendings={spendings} lookups={lookups} today={today} />
          )}
          <OutingActions outing={outing} afterDelete={back.href} />
        </CardContent>
      </Card>
    </>
  );
}
