import { amountAt, type Amounts } from "./amounts";
import type { Day } from "./dates";
import { periodAt } from "./period";
import { isSaving, termsPerYear } from "./pots";
import { cyclesPerYear, endedBefore } from "./schedule";
import type { Cycle, PotKind } from "./schemas";

/**
 * Posten's "Per termijn": what comes in and goes out in one termijn (pay period of the main income; calendar months
 * without one), and what is left to divide over the pots. Any unit, as long as all inputs share it.
 */

/** An active income or expense; only expenses have bounds. */
export interface BudgetItem {
  amounts: Amounts;
  cycle: Cycle;
  from?: Day | null;
  until?: Day | null;
}

/** An active pot. */
export interface BudgetPot {
  kind?: PotKind;
  amounts: Amounts;
  until?: Day | null;
}

export interface TermBudget {
  incomes: number;
  fixedCosts: number;
  /** incomes − fixedCosts: what's there for pots and over. */
  available: number;
  pots: { running: number; saving: number; total: number };
  /** incomes − fixedCosts − pots.total; negative: more divided than comes in. */
  toDivide: number;
  /** What the scenario's savings add per termijn; null when it uses none. */
  savings: number | null;
  /** toDivide + savings (0 without). */
  spendable: number;
}

/** Average per termijn at today's amount: per year / termijnen per year. 0 once its `until` is before today. */
export const perTerm = (item: BudgetItem, cycle: Cycle | undefined, today: Day): number =>
  endedBefore(item, today) ? 0 : (amountAt(item.amounts, today) * cyclesPerYear(item.cycle)) / termsPerYear(cycle);

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

/**
 * Incomes and expenses as their average per termijn; pots at the amount valid on the current termijn's first day
 * (exactly what they get this termijn). A pot or expense whose `until` is before today counts 0, a future `from`
 * already counts (a plan, like the monthly averages). `savingsPerMonth` is scaled to a termijn the same way.
 */
export function termBudget(
  input: { incomes: BudgetItem[]; expenses: BudgetItem[]; pots: BudgetPot[]; savingsPerMonth: number | null },
  cycle: Cycle | undefined,
  today: Day,
): TermBudget {
  const incomes = sum(input.incomes.map((item) => perTerm(item, cycle, today)));
  const fixedCosts = sum(input.expenses.map((item) => perTerm(item, cycle, today)));
  const amounts = potsThisTerm(input.pots, cycle, today);
  const potTotal = (saving: boolean) =>
    sum(amounts.filter((_, index) => isSaving(input.pots[index]) === saving));
  const saving = potTotal(true);
  const running = potTotal(false);
  const available = incomes - fixedCosts;
  const toDivide = available - saving - running;
  const savings = input.savingsPerMonth === null ? null : (input.savingsPerMonth * 12) / termsPerYear(cycle);
  return {
    incomes,
    fixedCosts,
    pots: { running, saving, total: running + saving },
    available,
    toDivide,
    savings,
    spendable: toDivide + (savings ?? 0),
  };
}

/** Each pot's amount this termijn (valid on the current termijn's first day), in input order; 0 once it has ended. */
export function potsThisTerm(pots: BudgetPot[], cycle: Cycle | undefined, today: Day): number[] {
  const termStart = periodAt(cycle, today).start;
  return pots.map((pot) => (endedBefore(pot, today) ? 0 : amountAt(pot.amounts, termStart)));
}
