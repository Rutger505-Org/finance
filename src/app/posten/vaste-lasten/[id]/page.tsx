import { ItemDetail, routeId } from "@/app/_components/items/item-detail";
import { repository } from "@/server/finance";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

const findExpense = async (params: Props["params"]) => {
  const id = routeId((await params).id);
  return id === null ? undefined : (await repository.listExpenses()).find((expense) => expense.id === id);
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await findExpense(params))?.name ?? "Vaste last" };
}

export default async function ExpensePage({ params }: Props) {
  const expense = await findExpense(params);
  if (!expense) notFound();
  return <ItemDetail kind="expense" item={expense} />;
}
