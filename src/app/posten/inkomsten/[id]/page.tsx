import { ItemDetail, routeId } from "@/app/_components/items/item-detail";
import { repository } from "@/server/finance";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

const findIncome = async (params: Props["params"]) => {
  const id = routeId((await params).id);
  return id === null ? undefined : (await repository.listIncomes()).find((income) => income.id === id);
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await findIncome(params))?.name ?? "Inkomen" };
}

export default async function IncomePage({ params }: Props) {
  const income = await findIncome(params);
  if (!income) notFound();
  return <ItemDetail kind="income" item={income} />;
}
