import { BackLink, BookedLinesCard, FactList, type Fact } from "@/app/_components/detail/detail-parts";
import { CashMarker } from "@/app/_components/cash-marker";
import { routeId } from "@/app/_components/items/item-detail";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isoDay, parseDay } from "@/lib/finance/dates";
import { outingHref } from "@/lib/finance/outing-calendar";
import { periodAt, periodHref, TERMIJN_PARAM } from "@/lib/finance/period";
import { potDate } from "@/lib/finance/pots";
import { countingDate, outingDates } from "@/lib/finance/spending";
import { dateLong, moneyEuros, potKindLabels } from "@/lib/format";
import { debtHref, potHref } from "@/lib/routes";
import { CATEGORY_PARAM, COUNTERPARTY_PARAM, NONE } from "@/lib/spending-filter";
import { EDIT_PARAM, withParams } from "@/lib/url";
import { cn } from "@/lib/utils";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

const findSpending = async (params: Props["params"]) => {
  const id = routeId((await params).id);
  return id === null ? undefined : (await repository.listSpendings()).find((spending) => spending.id === id);
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await findSpending(params))?.description ?? "Uitgave" };
}

/** One spending: amount, when it was paid and when it counts, its category, pot, outing, counterparty and bank lines. */
export default async function SpendingDetailPage({ params }: Props) {
  const spending = await findSpending(params);
  if (!spending) notFound();
  const today = getToday();
  const cycle = await repository.periodCycle();
  const current = periodAt(cycle, today);
  const outings = await repository.listOutings();
  const dates = outingDates(outings);
  const counts = countingDate(spending, dates);
  const termijn = periodAt(cycle, parseDay(counts));
  const termijnParam = termijn.start === current.start ? null : isoDay(termijn.start);
  // Lists in the termijn the spending counts in.
  const listHref = (changes: Record<string, string | null> = {}) =>
    withParams("/uitgaven", "", { [TERMIJN_PARAM]: termijnParam, ...changes });
  const category = (await repository.listCategories()).find((c) => c.id === spending.categoryId);
  const counterparty = (await repository.listCounterparties()).find((c) => c.id === spending.counterpartyId);
  const pot = (await repository.listPots()).find((p) => p.id === spending.potId);
  const outing = outings.find((o) => o.id === spending.outingId);
  const link = (href: string, label: string) => (
    <Link href={href} className="underline">
      {label}
    </Link>
  );

  const facts: Fact[] = [
    { label: "Betaald", value: `${dateLong(parseDay(spending.date))}${spending.time ? ` ${spending.time}` : ""}` },
    ...(counts !== spending.date ? [{ label: "Telt op", value: dateLong(parseDay(counts)), hint: pot?.kind === "saving" ? "de dag van het uitje; van het potje af toen je betaalde" : "de dag van het uitje" }] : []),
    {
      label: "Categorie",
      value: link(listHref({ [CATEGORY_PARAM]: category ? String(category.id) : NONE }), category?.name ?? "Geen categorie"),
      hint: category?.excluded ? "telt niet mee in de uitgaven" : undefined,
    },
    {
      label: "Potje",
      value: pot ? link(periodHref(potHref(pot.id), periodAt(cycle, parseDay(potDate(pot, spending, dates))), current), pot.name) : "Geen potje",
      hint: pot ? potKindLabels[pot.kind] : undefined,
    },
    { label: "Uitje", value: outing ? link(outingHref(outing.id), outing.name) : "Geen uitje" },
    {
      label: "Tegenrekening",
      value: counterparty ? link(listHref({ [COUNTERPARTY_PARAM]: String(counterparty.id) }), counterparty.name) : "Onbekend",
    },
  ];
  const debts = await repository.listDebts({ spendingId: spending.id });
  if (debts.length > 0) {
    facts.push({
      label: "Schuld afbetaald",
      value: debts.map((debt, index) => (
        <span key={debt.id}>
          {index > 0 && ", "}
          {link(debtHref(debt.id), debt.description)}
        </span>
      )),
    });
  }
  if (spending.cash) facts.push({ label: "Betaald met", value: <CashMarker /> });

  return (
    <>
      <BackLink href={listHref()} label="Uitgaven" />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0 sm:flex-nowrap">
          <div className="min-w-0 space-y-1">
            <CardTitle className="text-xl break-words">{spending.description}</CardTitle>
            <CardDescription>Uitgave</CardDescription>
            {spending.note && <p className="text-sm">{spending.note}</p>}
          </div>
          <div className="text-right">
            <p className={cn("text-3xl font-semibold tabular-nums", spending.amount < 0 && "text-green-400")}>
              {moneyEuros(spending.amount)}
            </p>
            {spending.amount < 0 && <p className="text-muted-foreground text-sm">terugbetaald</p>}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <FactList facts={facts} />
          <Link
            href={`${listHref({ [EDIT_PARAM]: String(spending.id) })}#uitgave-${spending.id}`}
            className="inline-block text-sm underline"
          >
            Bewerken
          </Link>
        </CardContent>
      </Card>
      <BookedLinesCard
        lines={await repository.listBookedLines({ spendingId: spending.id })}
        empty="Geen geboekte regels: met de hand ingevoerd."
      />
    </>
  );
}
