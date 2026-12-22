import { PieChart, type PieSlice } from "@/components/charts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { assignColors } from "@/lib/colors";
import type { Day } from "@/lib/finance/dates";
import type { ScenarioDto } from "@/lib/finance/schemas";
import { moneyEuros } from "@/lib/format";
import { potHref } from "@/lib/routes";
import { SCENARIO_PARAM } from "@/lib/scenario";
import { cn } from "@/lib/utils";
import { scenarioBudget, scenarioCycle } from "@/server/finance/budget";
import Link from "next/link";
import type { ReactNode } from "react";

const cents = (euros: number) => Math.round(euros * 100);

interface Line {
  label: ReactNode;
  value: number;
  strong?: boolean;
  muted?: boolean;
}

/**
 * What comes in and goes out per termijn and what is left to divide over the pots ("Per termijn", `termBudget`) for
 * the shown scenario, compared with the real one. `chart`: a pie of where the incomes go (Overzicht). Savings only
 * show when the scenario spreads them.
 */
export function TermBudgetCard({
  scenario,
  real,
  today,
  chart = false,
}: {
  scenario: ScenarioDto;
  real?: ScenarioDto;
  today: Day;
  chart?: boolean;
}) {
  // Both in the shown scenario's termijnen, so the difference compares like with like.
  const cycle = scenarioCycle(scenario.id);
  const budget = scenarioBudget(scenario, today, cycle);
  const difference =
    real !== undefined && real.id !== scenario.id
      ? budget.spendable - scenarioBudget(real, today, cycle).spendable
      : null;
  const shownPots = budget.pots.items.filter((item) => item.amount > 0);
  const bothKinds = shownPots.some(({ pot }) => pot.kind === "running") && shownPots.some(({ pot }) => pot.kind === "saving");
  const link = (href: string, label: string) => (
    <Link href={href} className="hover:underline">
      {label}
    </Link>
  );
  const lines: Line[] = [
    { label: link("/posten#inkomsten", "Inkomsten"), value: budget.incomes },
    { label: link("/posten#vaste-lasten", "Vaste lasten"), value: -budget.fixedCosts },
  ];
  if (shownPots.length > 0) {
    lines.push({ label: link("/potjes", "Potjes"), value: -budget.pots.total });
    if (chart) {
      // Overzicht: every pot, so each links to its page.
      for (const { pot, amount } of shownPots) {
        lines.push({ label: link(potHref(pot.id), pot.name), value: -amount, muted: true });
      }
    } else if (bothKinds) {
      lines.push({ label: "Lopend", value: -budget.pots.running, muted: true });
      lines.push({ label: "Sparen", value: -budget.pots.saving, muted: true });
    }
  }
  lines.push({ label: "Nog te verdelen", value: budget.toDivide, strong: true });

  const colors = assignColors(["fixed", ...shownPots.map(({ pot }) => `pot-${pot.id}`), "rest"]);
  const slices: PieSlice[] = [
    { key: "fixed", label: "Vaste lasten", value: cents(budget.fixedCosts), color: colors.get("fixed") },
    ...shownPots.map(({ pot, amount }) => ({
      key: `pot-${pot.id}`,
      label: pot.name,
      value: cents(amount),
      color: colors.get(`pot-${pot.id}`),
    })),
    ...(budget.toDivide > 0
      ? [{ key: "rest", label: "Nog te verdelen", value: cents(budget.toDivide), color: colors.get("rest") }]
      : []),
  ].filter((slice) => slice.value > 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Per termijn</CardTitle>
        <CardDescription>
          {cycle ? "Per termijn van het hoofdinkomen" : "Per kalendermaand (geen hoofdinkomen)"}: actieve posten
          gemiddeld, potjes met hun bedrag van deze termijn
          {budget.savings !== null && scenario.startDate ? ", spaargeld vanaf de startdatum" : ""}.{" "}
          <Link href="/posten" className="underline">
            Posten
          </Link>
          {" · "}
          <Link href="/potjes" className="underline">
            Potjes
          </Link>
          {budget.savings !== null && (
            <>
              {" · "}
              <Link href={`/spaargeld?${SCENARIO_PARAM}=${scenario.id}`} className="underline">
                Spaargeld
              </Link>
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className={cn(chart && "grid items-start gap-6 md:grid-cols-2")}>
        {chart && (
          <div className="min-w-0">
            {slices.length > 0 ? (
              <PieChart title="Waar de inkomsten per termijn heen gaan" slices={slices} />
            ) : (
              <p className="text-muted-foreground text-sm">Nog geen inkomsten.</p>
            )}
          </div>
        )}
        <div className="space-y-1 text-sm tabular-nums">
          {lines.map((line, index) => (
            <p
              key={index}
              className={cn(
                "flex justify-between gap-3",
                line.muted && "text-muted-foreground pl-4 text-xs",
                line.strong && "border-t pt-1 text-base font-medium",
              )}
            >
              <span>{line.label}</span>
              <span className={cn(line.value < 0 && line.strong && "text-red-700")}>{moneyEuros(line.value)}</span>
            </p>
          ))}
          {budget.toDivide < 0 && (
            <p className="text-xs text-red-700">Meer verdeeld dan er binnenkomt: verlaag een potje of een vaste last.</p>
          )}
          {budget.toDivide > 0 && (
            <p className="text-muted-foreground text-xs">
              Nog niet verdeeld:{" "}
              <Link href="/potjes" className="underline">
                verhoog een potje
              </Link>{" "}
              of maak er een bij.
            </p>
          )}
          {budget.savings !== null && (
            <>
              <p className="flex justify-between pt-2">
                <span>Uit spaargeld</span>
                <span>{moneyEuros(budget.savings)}</span>
              </p>
              <p className="flex justify-between border-t pt-1 font-medium">
                <span>Te besteden</span>
                <span className={cn(budget.spendable < 0 && "text-red-700")}>{moneyEuros(budget.spendable)}</span>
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
        </div>
      </CardContent>
    </Card>
  );
}
