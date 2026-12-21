import { FixedAccountCard } from "@/app/_components/items/fixed-account-card";
import {
  ItemsSection,
  type ItemRow,
} from "@/app/_components/items/items-section";
import { itemRow, monthlySlices, perMonth } from "@/app/_components/items/rows";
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
import { potsPerMonth } from "@/lib/finance/pots";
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

/** Incomes and fixed costs of the selected scenario on one page, with what's left per month, the transfers and the fixed-costs account (`?datum=`). */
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
      <MonthlyCard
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

/** Average incomes minus fixed costs and pots per month, plus what the savings of this scenario add; compared with the real one. */
function MonthlyCard({
  scenario,
  real,
  today,
}: {
  scenario: ScenarioDto;
  real?: ScenarioDto;
  today: Day;
}) {
  const incomes = repository.listIncomes();
  const expenses = repository.listExpenses();
  const accounts = repository.listSavingsAccounts();
  const pots = repository.listPots().filter((pot) => pot.active);
  const scenarioId = scenario.id;
  /** The scenario's active pots as average monthly euros; termijnen of its main income, else calendar months. */
  const potsCache = new Map<number, { count: number; perMonth: number }>();
  const potsOf = (id: number) => {
    const cached = potsCache.get(id);
    if (cached) return cached;
    const own = inScenario(pots, id);
    const cycle = mainIncome(inScenario(incomes, id).filter((income) => income.active))?.cycle;
    log.debug("pots per month", { scenarioId: id, potIds: own.map((pot) => pot.id), cycle: cycle?.type ?? "calendar" });
    const result = {
      count: own.length,
      perMonth: potsPerMonth(
        own.map((pot) => ({
          amounts: parseAmounts(pot.amounts),
          from: parseDay(pot.from),
          until: pot.until === null ? null : parseDay(pot.until),
        })),
        cycle,
        today,
      ),
    };
    potsCache.set(id, result);
    return result;
  };
  const left = (id: number) =>
    perMonth(inScenario(incomes, id), today) -
    perMonth(inScenario(expenses, id), today) -
    potsOf(id).perMonth;
  const ownPots = potsOf(scenarioId);
  const spendable = (s: ScenarioDto) =>
    left(s.id) + (savingsPerMonth(accounts, s, today) ?? 0);
  const own = left(scenarioId);
  const savings = savingsPerMonth(accounts, scenario, today);
  const difference =
    real !== undefined && real.id !== scenarioId
      ? spendable(scenario) - spendable(real)
      : null;
  const lines: { label: string; value: number; strong?: boolean }[] = [
    { label: "Inkomsten", value: perMonth(inScenario(incomes, scenarioId), today) },
    {
      label: "Vaste lasten",
      value: -perMonth(inScenario(expenses, scenarioId), today),
    },
  ];
  if (ownPots.count > 0) lines.push({ label: "Potjes", value: -ownPots.perMonth });
  lines.push({ label: "Over", value: own, strong: savings === null });
  if (savings !== null) {
    lines.push({ label: "Uit spaargeld", value: savings });
    lines.push({ label: "Te besteden", value: own + savings, strong: true });
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Per maand</CardTitle>
        <CardDescription>
          Gemiddeld, actieve posten, potjes en spaarrekeningen in deze situatie
          {savings !== null && scenario.startDate ? " (spaargeld vanaf de startdatum)" : ""}.{" "}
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
              line.strong && "border-t pt-1 font-medium",
            )}
          >
            <span>{line.label}</span>
            <span
              className={cn(line.value < 0 && line.strong && "text-red-700")}
            >
              {moneyEuros(line.value)}
            </span>
          </p>
        ))}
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
