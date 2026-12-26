import { StackedBar } from "@/components/charts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MUTED_COLOR } from "@/lib/colors";
import { moneyEuros } from "@/lib/format";
import { expenseHref, incomeHref, potHref } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { ScenarioBudget } from "@/server/finance/budget";
import { ChevronRight } from "lucide-react";
import Link from "next/link";

const cents = (euros: number) => Math.round(euros * 100);

interface Item {
  key: string;
  name: string;
  href: string;
  amount: number;
  color?: string;
}

function Group({ label, amount, items }: { label: string; amount: number; items: Item[] }) {
  return (
    <details className="group border-b">
      <summary className="hover:bg-muted/50 -mx-2 flex cursor-pointer list-none items-center justify-between gap-3 rounded-md px-2 py-1.5 transition-colors [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-1.5">
          <ChevronRight className="text-muted-foreground size-3.5 transition-transform group-open:rotate-90" aria-hidden />
          {label}
        </span>
        <span>{moneyEuros(amount)}</span>
      </summary>
      <ul className="pb-2 pl-5">
        {items.map((item) => (
          <li key={item.key}>
            <Link href={item.href} className="hover:bg-muted/50 -mx-2 flex justify-between gap-3 rounded-md px-2 py-0.5 text-neutral-300 transition-colors">
              <span className="flex min-w-0 items-center gap-2">
                {item.color && <span className="size-2 shrink-0 rounded-sm" style={{ background: item.color }} />}
                <span className="truncate">{item.name}</span>
              </span>
              <span>{moneyEuros(item.amount)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * "Plan per termijn" (`termBudget`): what's left after fixed costs, and how it's divided over running pots, saving pots
 * and over (too much divided when negative); incomes and fixed costs below. `difference`: against the real scenario.
 */
export function PlanCard({
  budget,
  potColor,
  title = "Plan per termijn",
  difference = null,
}: {
  budget: ScenarioBudget;
  potColor: (id: number) => string;
  title?: string;
  difference?: number | null;
}) {
  const pots = budget.pots.items.filter((item) => item.amount > 0);
  const potItems = (kind: "running" | "saving") =>
    pots
      .filter(({ pot }) => pot.kind === kind)
      .map(({ pot, amount }) => ({ key: `p${pot.id}`, name: pot.name, href: potHref(pot.id), amount, color: potColor(pot.id) }));
  const running = potItems("running");
  const saving = potItems("saving");
  const parts = [
    ...[...running, ...saving].map((item) => ({ key: item.key, label: item.name, value: cents(item.amount), color: item.color })),
    { key: "over", label: "Over", value: cents(budget.toDivide), color: MUTED_COLOR },
  ];
  return (
    <Card>
      <CardHeader className="flex flex-row items-baseline justify-between space-y-0">
        <CardTitle className="text-base">{title}</CardTitle>
        <Link href="/posten" className="text-muted-foreground text-xs underline">
          Posten
        </Link>
      </CardHeader>
      <CardContent className="space-y-2 text-sm tabular-nums">
        <div>
          <p className={cn("text-4xl font-semibold", budget.available < 0 && "text-red-400")}>{moneyEuros(budget.available)}</p>
          <p className="text-muted-foreground">na vaste lasten, voor potjes en over</p>
        </div>
        <StackedBar title="Hoe dat verdeeld is" parts={parts} />
        <div className="pt-1">
          {running.length > 0 && <Group label="Lopende potjes" amount={budget.pots.running} items={running} />}
          {saving.length > 0 && <Group label="Spaarpotjes" amount={budget.pots.saving} items={saving} />}
          <p className="flex justify-between py-1.5 pl-5 font-semibold">
            <span>{budget.toDivide < 0 ? "Te veel verdeeld" : "Over"}</span>
            <span className={cn(budget.toDivide < 0 && "text-red-400")}>{moneyEuros(budget.toDivide)}</span>
          </p>
        </div>
        {budget.toDivide < 0 && <p className="text-xs text-red-400">Meer verdeeld dan er binnenkomt: verlaag een potje of een vaste last.</p>}
        {budget.savings !== null && (
          <>
            <p className="flex justify-between pt-1">
              <span>Uit spaargeld</span>
              <span>{moneyEuros(budget.savings)}</span>
            </p>
            <p className="flex justify-between border-t pt-1 font-medium">
              <span>Te besteden</span>
              <span className={cn(budget.spendable < 0 && "text-red-400")}>{moneyEuros(budget.spendable)}</span>
            </p>
          </>
        )}
        <div className="text-muted-foreground pt-2">
          <Group
            label="Inkomsten"
            amount={budget.incomes}
            items={budget.incomeItems.map(({ item, amount }) => ({ key: `i${item.id}`, name: item.name, href: incomeHref(item.id), amount }))}
          />
          <Group
            label="Vaste lasten"
            amount={-budget.fixedCosts}
            items={budget.expenseItems
              .filter(({ amount }) => amount > 0)
              .map(({ item, amount }) => ({ key: `e${item.id}`, name: item.name, href: expenseHref(item.id), amount }))}
          />
        </div>
        {difference !== null && (
          <p className="text-muted-foreground flex justify-between pt-1">
            <span>Verschil met de echte situatie</span>
            <span>
              {difference > 0 ? "+" : ""}
              {moneyEuros(difference)}
            </span>
          </p>
        )}
      </CardContent>
    </Card>
  );
}
