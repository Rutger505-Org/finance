import { PieChart } from "@/components/charts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MUTED_COLOR } from "@/lib/colors";
import { moneyEuros } from "@/lib/format";
import type { ScenarioBudget } from "@/server/finance/budget";
import Link from "next/link";

const cents = (euros: number) => Math.round(euros * 100);

/** Where the money after fixed costs goes per termijn: every pot's planned amount, and what's over. */
export function MoneyPieCard({ budget, potColor }: { budget: ScenarioBudget; potColor: (id: number) => string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Waar je geld naartoe gaat</CardTitle>
        <CardDescription>
          {moneyEuros(budget.available)} per termijn na vaste lasten, verdeeld over je{" "}
          <Link href="/potjes" className="underline">
            potjes
          </Link>
          {budget.toDivide < 0 && <span className="text-red-400"> · {moneyEuros(-budget.toDivide)} te veel verdeeld</span>}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <PieChart
          title="Geld na vaste lasten per potje"
          slices={[
            ...budget.pots.items.map(({ pot, amount }) => ({ key: `pot-${pot.id}`, label: pot.name, value: cents(amount), color: potColor(pot.id) })),
            { key: "over", label: "Over", value: cents(budget.toDivide), color: MUTED_COLOR },
          ]}
        />
      </CardContent>
    </Card>
  );
}
