import "server-only";

import { parseAmounts } from "@/lib/finance/amounts";
import { perTerm, potsThisTerm, termBudget, type BudgetItem, type TermBudget } from "@/lib/finance/budget";
import { parseDay, type Day } from "@/lib/finance/dates";
import { mainIncome } from "@/lib/finance/period";
import { inScenario, savingsPerMonth } from "@/lib/finance/savings";
import type { Cycle, ExpenseDto, IncomeDto, PotDto, ScenarioDto } from "@/lib/finance/schemas";
import { logger } from "@/server/log";
import { repository } from ".";
import type { LeftoverPlan } from "./repository";

const log = logger("budget");

const optionalDay = (iso: string | null | undefined) => (iso ? parseDay(iso) : null);

export const incomeItem = (item: IncomeDto): BudgetItem => ({ amounts: parseAmounts(item.amounts), cycle: item.cycle });

export const expenseItem = (item: ExpenseDto): BudgetItem => ({
  amounts: parseAmounts(item.amounts),
  cycle: item.cycle,
  from: optionalDay(item.from),
  until: optionalDay(item.until),
});

const potItem = (pot: PotDto) => ({ kind: pot.kind, amounts: parseAmounts(pot.amounts), until: optionalDay(pot.until) });

/** Active incomes, expenses and pots of a scenario. */
export async function scenarioItems(scenarioId: number) {
  return {
    incomes: inScenario(await repository.listIncomes(), scenarioId).filter((income) => income.active),
    expenses: inScenario(await repository.listExpenses(), scenarioId).filter((expense) => expense.active),
    pots: inScenario(await repository.listPots(), scenarioId).filter((pot) => pot.active),
  };
}

/** The termijn of a scenario: the cycle of its main income, undefined = calendar months. */
export const scenarioCycle = async (scenarioId: number): Promise<Cycle | undefined> =>
  mainIncome((await scenarioItems(scenarioId)).incomes)?.cycle;

export interface ScenarioBudget extends TermBudget {
  /** The scenario's active pots with their amount this termijn (0 once ended). */
  pots: TermBudget["pots"] & { items: { pot: PotDto; amount: number }[] };
  /** Each active income and expense at its average per termijn (what `incomes` / `fixedCosts` add up). */
  incomeItems: { item: IncomeDto; amount: number }[];
  expenseItems: { item: ExpenseDto; amount: number }[];
}

const cents = (euros: number) => Math.round(euros * 100);

/** The plan `repository.leftoverTerm` takes, from the real scenario's budget. */
export const leftoverPlan = (budget: ScenarioBudget): LeftoverPlan => ({
  income: cents(budget.incomes),
  fixed: cents(budget.fixedCosts),
  pots: cents(budget.pots.total),
  toDivide: cents(budget.toDivide),
});

/**
 * Posten's "Per termijn" for a scenario (`termBudget`): its active incomes, expenses and pots, its savings spread.
 * `termijn` defaults to the scenario's own termijn; pass another scenario's to compare like with like.
 */
export async function scenarioBudget(
  scenario: ScenarioDto,
  today: Day,
  termijn?: Cycle,
): Promise<ScenarioBudget> {
  const cycle = termijn ?? (await scenarioCycle(scenario.id));
  const { incomes, expenses, pots } = await scenarioItems(scenario.id);
  log.debug("term budget", { scenarioId: scenario.id, potIds: pots.map((pot) => pot.id), cycle: cycle?.type ?? "calendar" });
  const potItems = pots.map(potItem);
  const budget = termBudget(
    {
      incomes: incomes.map(incomeItem),
      expenses: expenses.map(expenseItem),
      pots: potItems,
      savingsPerMonth: savingsPerMonth(await repository.listSavingsAccounts(), scenario, today),
    },
    cycle,
    today,
  );
  const amounts = potsThisTerm(potItems, cycle, today);
  return {
    ...budget,
    pots: { ...budget.pots, items: pots.map((pot, index) => ({ pot, amount: amounts[index] })) },
    incomeItems: incomes.map((item) => ({ item, amount: perTerm(incomeItem(item), cycle, today) })),
    expenseItems: expenses.map((item) => ({ item, amount: perTerm(expenseItem(item), cycle, today) })),
  };
}

/** Whether a scenario spreads savings accounts ("Uit spaargeld"); only then do savings show. */
export const usesSavings = async (scenario: ScenarioDto, today: Day): Promise<boolean> =>
  savingsPerMonth(await repository.listSavingsAccounts(), scenario, today) !== null;
