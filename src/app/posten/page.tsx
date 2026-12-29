import { FixedAccountCard } from "@/app/_components/items/fixed-account-card";
import {
  ItemsSection,
  type ItemRow,
} from "@/app/_components/items/items-section";
import { itemRow, monthlySlices } from "@/app/_components/items/rows";
import { ScenarioBar } from "@/app/_components/items/scenario-bar";
import { TransfersCard } from "@/app/_components/items/transfers-card";
import { PieChart } from "@/components/charts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isValidIsoDate, isoDay, parseDay } from "@/lib/finance/dates";
import { inScenario } from "@/lib/finance/savings";
import { EXPENSE_PATH, INCOME_PATH } from "@/lib/routes";
import { TermBudgetCard } from "@/app/_components/term-budget-card";
import { today as getToday, repository } from "@/server/finance";
import { selectedScenario } from "@/server/scenario";
import { SCENARIO_PARAM } from "@/lib/scenario";
import { param, searchString } from "@/lib/url";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Posten" };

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
  const incomes = inScenario(await repository.listIncomes(), selected.id);
  const expenses = inScenario(await repository.listExpenses(), selected.id);
  return (
    <>
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold">Inkomsten en vaste lasten</h1>
        <ScenarioBar scenarios={scenarios} selected={selected} />
      </div>
      <TermBudgetCard scenario={selected} real={scenarios.find((s) => s.real)} today={today} />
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
        anchor="inkomsten"
        detailPath={INCOME_PATH}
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
        anchor="vaste-lasten"
        detailPath={EXPENSE_PATH}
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
