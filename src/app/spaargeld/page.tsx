import { ScenarioPicker } from "@/components/pickers";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { isoDay, parseDay } from "@/lib/finance/dates";
import {
  inScenario,
  savingsBalance,
  savingsPerMonth,
  summarizeAccount,
} from "@/lib/finance/savings";
import { projectSavings } from "@/lib/finance/savings-projection";
import { dateLong, moneyEuros } from "@/lib/format";
import { SCENARIO_PARAM } from "@/lib/scenario";
import { param, type SearchParams } from "@/lib/url";
import { cn } from "@/lib/utils";
import { today as getToday, repository } from "@/server/finance";
import { logger } from "@/server/log";
import { selectedScenario } from "@/server/scenario";
import type { Metadata } from "next";
import { SavingsChart } from "./savings-chart";
import { SavingsList } from "./savings-list";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Spaargeld" };

const log = logger("spaargeld");

/** Savings accounts in the selected scenario (`?scenario=`): their course over the months, totals and the accounts. */
export default async function SavingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const today = getToday();
  const { scenarios, selected } = await selectedScenario(param(params, SCENARIO_PARAM));
  const accounts = await repository.listSavingsAccounts();
  const checkpoints = await repository.listSavingsCheckpoints();
  const counting = new Set(inScenario(accounts, selected.id).map((account) => account.id));
  const projection = projectSavings(
    accounts.map((account) => ({
      account,
      checkpoints: checkpoints.filter((c) => c.savingsAccountId === account.id),
    })),
    selected,
    today,
  );
  log.debug("savings projection", {
    scenario: selected.id,
    accounts: accounts.length,
    counting: counting.size,
    lines: projection.lines.length,
    points: projection.days.length,
  });
  const total = accounts.reduce(
    (sum, account) => sum + (savingsBalance(account) ?? 0),
    0,
  );
  return (
    <>
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold">Spaargeld</h1>
        <ScenarioPicker scenarios={scenarios} selected={selected} />
      </div>
      {projection.lines.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Verloop</CardTitle>
            <CardDescription>
              Tot vandaag het echte saldo (checkpoints en overboekingen),
              daarna gestippeld wat gepland is: de geplande uitgaven van elke
              rekening en, voor de rekeningen die in deze situatie meetellen,
              het bedrag per maand
              {selected.startDate
                ? ` vanaf ${dateLong(parseDay(selected.startDate))}`
                : ""}
              . Een rekening die niet meetelt blijft verder gelijk.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <SavingsChart projection={projection} />
          </CardContent>
        </Card>
      )}
      {accounts.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Totaal {moneyEuros(total)}</CardTitle>
            <CardDescription>
              Saldo van elke spaarrekening: het laatste checkpoint plus de
              overboekingen sindsdien. Per maand uit spaargeld telt
              mee in &ldquo;Per maand&rdquo; bij Posten, alleen in de situaties
              van de rekening en vanaf hun startdatum.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1 text-sm tabular-nums">
            {scenarios.map((scenario) => {
              const perMonth = savingsPerMonth(accounts, scenario, today);
              return (
                <p
                  key={scenario.id}
                  className={cn(
                    "flex justify-between",
                    scenario.id === selected.id && "font-medium",
                  )}
                >
                  <span>Per maand uit spaargeld · {scenario.name}</span>
                  <span>{perMonth === null ? "–" : moneyEuros(perMonth)}</span>
                </p>
              );
            })}
          </CardContent>
        </Card>
      )}
      <SavingsList
        accounts={accounts.map((account) => ({
          account,
          balance: savingsBalance(account),
          // The spread as it counts in the selected scenario; one that doesn't count shows its own from now.
          summary: summarizeAccount(
            account,
            today,
            counting.has(account.id) ? selected.startDate : null,
          ),
        }))}
        scenarios={scenarios}
        today={isoDay(today)}
      />
    </>
  );
}
