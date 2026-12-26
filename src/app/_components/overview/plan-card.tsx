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
  meta?: string;
}

function Group({ label, meta, amount, items }: { label: string; meta?: string; amount: number; items: Item[] }) {
  return (
    <details className="group border-b">
      <summary className="hover:bg-muted/50 -mx-2 flex cursor-pointer list-none items-center justify-between gap-3 rounded-md px-2 py-1.5 transition-colors [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-1.5">
          <ChevronRight className="text-muted-foreground size-3.5 transition-transform group-open:rotate-90" aria-hidden />
          {label}
          {meta && <span className="text-muted-foreground">{meta}</span>}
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
                {item.meta && <span className="text-muted-foreground">{item.meta}</span>}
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
 * "Plan per termijn" (`termBudget`): incomes − fixed costs − pots = nog te verdelen, every euro a destination. The bar
 * shows where the incomes go (hover a part); each line opens on its items. `difference`: against the real scenario.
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
  const parts = [
    { key: "fixed", label: "Vaste lasten", value: cents(budget.fixedCosts), color: MUTED_COLOR },
    ...pots.map(({ pot, amount }) => ({ key: `pot-${pot.id}`, label: pot.name, value: cents(amount), color: potColor(pot.id) })),
  ];
  const potMeta =
    budget.pots.running > 0 && budget.pots.saving > 0
      ? `(lopend ${Math.round(budget.pots.running)} · sparen ${Math.round(budget.pots.saving)})`
      : undefined;
  return (
    <Card>
      <CardHeader className="flex flex-row items-baseline justify-between space-y-0">
        <CardTitle className="text-base">{title}</CardTitle>
        <Link href="/posten" className="text-muted-foreground text-xs underline">
          Posten
        </Link>
      </CardHeader>
      <CardContent className="space-y-2 text-sm tabular-nums">
        <StackedBar title="Waar de inkomsten per termijn heen gaan" parts={parts} total={Math.max(cents(budget.incomes), parts.reduce((s, p) => s + p.value, 0))} />
        <div className="pt-1">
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
              .map(({ item, amount }) => ({ key: `e${item.id}`, name: item.name, href: expenseHref(item.id), amount, color: MUTED_COLOR }))}
          />
          <Group
            label="Potjes"
            meta={potMeta}
            amount={-budget.pots.total}
            items={pots.map(({ pot, amount }) => ({
              key: `p${pot.id}`,
              name: pot.name,
              href: potHref(pot.id),
              amount,
              color: potColor(pot.id),
              meta: pot.kind === "running" ? "· lopend" : "· sparen",
            }))}
          />
        </div>
        <p className="flex justify-between pt-1 font-semibold">
          <span>Nog te verdelen</span>
          <span className={cn(budget.toDivide < 0 ? "text-red-400" : budget.toDivide === 0 ? "text-green-400" : "text-amber-400")}>
            {moneyEuros(budget.toDivide)}
          </span>
        </p>
        {budget.toDivide < 0 && <p className="text-xs text-red-400">Meer verdeeld dan er binnenkomt: verlaag een potje of een vaste last.</p>}
        {budget.toDivide > 0 && (
          <p className="text-muted-foreground text-xs">
            Nog geen bestemming:{" "}
            <Link href="/potjes" className="underline">
              verhoog een potje
            </Link>{" "}
            of maak er een bij.
          </p>
        )}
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
