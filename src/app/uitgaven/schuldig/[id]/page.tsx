import { BackLink, Badge, FactList, type Fact } from "@/app/_components/detail/detail-parts";
import { routeId } from "@/app/_components/items/item-detail";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { parseDay } from "@/lib/finance/dates";
import { outingHref } from "@/lib/finance/outing-calendar";
import { dateLong, moneyEuros, potKindLabels } from "@/lib/format";
import { DEBTS_PATH, potHref, spendingHref } from "@/lib/routes";
import { repository } from "@/server/finance";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

const findDebt = async (params: Props["params"]) => {
  const id = routeId((await params).id);
  return id === null ? undefined : (await repository.listDebts()).find((debt) => debt.id === id);
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await findDebt(params))?.description ?? "Schuldig" };
}

/** One debt: what it was, to whom, and the spending that paid it back. Edited on the list. */
export default async function DebtPage({ params }: Props) {
  const debt = await findDebt(params);
  if (!debt) notFound();
  const pot = (await repository.listPots()).find((p) => p.id === debt.potId);
  const outing = (await repository.listOutings()).find((o) => o.id === debt.outingId);
  const spending = (await repository.listSpendings()).find((s) => s.id === debt.spendingId);
  const link = (href: string, label: string) => (
    <Link href={href} className="underline">
      {label}
    </Link>
  );
  const facts: Fact[] = [
    { label: "Uitgegeven", value: dateLong(parseDay(debt.date)) },
    { label: "Aan wie", value: debt.creditor ?? "Onbekend" },
    { label: "Categorie", value: (await repository.listCategories()).find((c) => c.id === debt.categoryId)?.name ?? "Geen categorie" },
    { label: "Potje", value: pot ? link(potHref(pot.id), pot.name) : "Geen potje", hint: pot ? potKindLabels[pot.kind] : undefined },
    { label: "Uitje", value: outing ? link(outingHref(outing.id), outing.name) : "Geen uitje" },
  ];
  if (spending) facts.push({ label: "Betaald", value: link(spendingHref(spending.id), dateLong(parseDay(spending.date))) });

  return (
    <>
      <BackLink href={DEBTS_PATH} label="Schuldig" />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0 sm:flex-nowrap">
          <div className="min-w-0 space-y-1">
            <CardTitle className="text-xl break-words">
              {debt.description}
              <Badge tone={spending ? "emerald" : "amber"}>{spending ? "betaald" : "nog te betalen"}</Badge>
            </CardTitle>
            <CardDescription>Schuldig</CardDescription>
            {debt.note && <p className="text-sm">{debt.note}</p>}
          </div>
          <p className="text-3xl font-semibold tabular-nums">{moneyEuros(debt.amount)}</p>
        </CardHeader>
        <CardContent>
          <FactList facts={facts} />
        </CardContent>
      </Card>
    </>
  );
}
