import { FixedAccountCard } from "@/app/_components/items/fixed-account-card";
import {
  ItemsSection,
  type ItemRow,
} from "@/app/_components/items/items-section";
import { itemRow, monthlySlices } from "@/app/_components/items/rows";
import { ScenarioBar } from "@/app/_components/items/scenario-bar";
import { TransfersCard } from "@/app/_components/items/transfers-card";
import { PieChart } from "@/components/charts";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { parseAmounts } from "@/lib/finance/amounts";
import { isValidIsoDate, isoDay, parseDay, type Day } from "@/lib/finance/dates";
import { mainIncome } from "@/lib/finance/period";
import { termBudget } from "@/lib/finance/budget";
import { inScenario, savingsPerMonth } from "@/lib/finance/savings";
import type { ScenarioDto } from "@/lib/finance/schemas";
import { moneyEuros } from "@/lib/format";
import { cn } from "@/lib/utils";
import { today as getToday, repository } from "@/server/finance";
import { logger } from "@/server/log";
import { selectedScenario } from "@/server/scenario";
import { SCENARIO_PARAM } from "@/lib/scenario";
import { param, searchString } from "@/lib/url";
import type { Metadata } from "next";
import Link from "next/link";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Posten" };

const log = logger("posten");

/** Incomes and fixed costs of the selected scenario on one page, with what's left to divide per termijn, the transfers and the fixed-costs account (`?datum=`). */
export default async function PostenPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const datum = param(params, "datum");
  const scenarioParam = param(params, SCENARIO_PARAM);
  const today = getToday();
  const day =
    datum !== undefined && isValidIsoDate(datum)
      ? parseDay(datum)
      : today;
  const { scenarios, selected } = await selectedScenario(scenarioParam);
  const incomes = inScenario(repository.listIncomes(), selected.id);
  const expenses = inScenario(repository.listExpenses(), selected.id);
  return (
    <>
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold">Inkomsten en vaste lasten</h1>
        <ScenarioBar scenarios={scenarios} selected={selected} />
      </div>
      <TermCard
        scenario={selected}
        real={scenarios.find((s) => s.real)}
        today={today}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Inkomsten per maand</CardTitle>
          </CardHeader>
          <CardContent>
            <PieChart
              title="Verdeling inkomsten per maand"
              slices={monthlySlices(incomes, today)}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Vaste lasten per maand</CardTitle>
          </CardHeader>
          <CardContent>
            <PieChart
              title="Verdeling vaste lasten per maand"
              slices={monthlySlices(expenses, today)}
            />
          </CardContent>
        </Card>
      </div>
      <ItemsSection
        kind="income"
        title="Inkomsten"
        today={isoDay(today)}
        scenarios={scenarios}
        selected={selected}
        rows={incomes.map((item): ItemRow => ({
          item,
          ...itemRow(item, today),
        }))}
      />
      <ItemsSection
        kind="expense"
        title="Vaste lasten"
        today={isoDay(today)}
        scenarios={scenarios}
        selected={selected}
        rows={expenses.map((item): ItemRow => ({
          item,
          ...itemRow(item, today),
        }))}
      />
      {selected.real && (
        <>
          <TransfersCard today={today} />
          <FixedAccountCard
            day={day}
            today={today}
            // The shown scenario explicitly, also when it came from the cookie.
            search={searchString({ ...params, [SCENARIO_PARAM]: String(selected.id) })}
          />
        </>
      )}
    </>
  );
}

/** What comes in and goes out per termijn and what is left to divide over the pots; compared with the real scenario. */
function TermCard({
  scenario,
  real,
  today,
}: {
  scenario: ScenarioDto;
  real?: ScenarioDto;
  today: Day;
}) {
  const incomes = repository.listIncomes().filter((income) => income.active);
  const expenses = repository.listExpenses().filter((expense) => expense.active);
  const accounts = repository.listSavingsAccounts();
  const pots = repository.listPots().filter((pot) => pot.active);
  const optionalDay = (iso: string | null | undefined) => (iso ? parseDay(iso) : null);
  const ownPots = inScenario(pots, scenario.id).filter((pot) => pot.until === null || parseDay(pot.until) >= today);
  // Both in the shown scenario's termijnen, so the difference compares like with like.
  const cycle = mainIncome(inScenario(incomes, scenario.id))?.cycle;
  const budgetOf = (s: ScenarioDto) => {
    const potsOf = inScenario(pots, s.id);
    log.debug("term budget", { scenarioId: s.id, potIds: potsOf.map((pot) => pot.id), cycle: cycle?.type ?? "calendar" });
    return termBudget(
      {
        incomes: inScenario(incomes, s.id).map((item) => ({ amounts: parseAmounts(item.amounts), cycle: item.cycle })),
        expenses: inScenario(expenses, s.id).map((item) => ({
          amounts: parseAmounts(item.amounts),
          cycle: item.cycle,
          from: optionalDay(item.from),
          until: optionalDay(item.until),
        })),
        pots: potsOf.map((pot) => ({ kind: pot.kind, amounts: parseAmounts(pot.amounts), until: optionalDay(pot.until) })),
        savingsPerMonth: savingsPerMonth(accounts, s, today),
      },
      cycle,
      today,
    );
  };
  const budget = budgetOf(scenario);
  const difference =
    real !== undefined && real.id !== scenario.id ? budget.spendable - budgetOf(real).spendable : null;
  const bothKinds = ownPots.some((pot) => pot.kind === "running") && ownPots.some((pot) => pot.kind === "saving");
  const lines: { label: string; value: number; strong?: boolean; muted?: boolean }[] = [
    { label: "Inkomsten", value: budget.incomes },
    { label: "Vaste lasten", value: -budget.fixedCosts },
  ];
  if (ownPots.length > 0) {
    lines.push({ label: "Potjes", value: -budget.pots.total });
    if (bothKinds) {
      lines.push({ label: "Lopend", value: -budget.pots.running, muted: true });
      lines.push({ label: "Sparen", value: -budget.pots.saving, muted: true });
    }
  }
  lines.push({ label: "Nog te verdelen", value: budget.toDivide, strong: true });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Per termijn</CardTitle>
        <CardDescription>
          {cycle ? "Per termijn van het hoofdinkomen" : "Per kalendermaand (geen hoofdinkomen)"}: actieve posten
          gemiddeld, potjes met hun bedrag van deze termijn
          {budget.savings !== null && scenario.startDate ? ", spaargeld vanaf de startdatum" : ""}.{" "}
          <Link href="/potjes" className="underline">
            Potjes
          </Link>
          {" · "}
          <Link href={`/spaargeld?${SCENARIO_PARAM}=${scenario.id}`} className="underline">
            Spaargeld
          </Link>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-1 text-sm tabular-nums">
        {lines.map((line) => (
          <p
            key={line.label}
            className={cn(
              "flex justify-between",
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
      </CardContent>
    </Card>
  );
}
