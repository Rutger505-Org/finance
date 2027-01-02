import type { Change } from "./balances";
import type { ToPay } from "./leftover";
import type { Period } from "./period";
import type { Movement } from "./plan";

/**
 * "Over" shown like a running pot for the current termijn: what was there for spendings without a pot, and what is left
 * of it. Not a pot: nobody picks its amount, it is what the account holds beyond the running pots. All amounts cents.
 */

const sum = (items: { amount: number }[]) => items.reduce((total, item) => total + item.amount, 0);

export interface LeftoverTerm {
  /** balance + used: what this termijn really had for spendings without a pot. */
  available: number;
  /** funds − what the running pots have left (an overspent one counts negative: that shortage is the pot's, not Over's). */
  balance: number;
  /** What the running pots and Over together miss on the current account; 0 when everything is covered. */
  shortfall: number;
  /** The overspent running pots, most first; `amount` positive. Σ − balance = shortfall when there is one. */
  overspent: { potId: number; amount: number }[];
}

/**
 * `funds`: on the current account for running pots and Over today (free to spend − `toBuffer` − `toFixed`, and what
 * moved after the balance). `pots`: what each running pot has left of the termijn. `used`: spendings without a pot
 * counting in the termijn, open debts included, exactly as the pots count theirs.
 */
export function leftoverTerm(input: { funds: number; pots: { potId: number; balance: number }[]; used: number }): LeftoverTerm {
  const balance = input.funds - input.pots.reduce((total, pot) => total + pot.balance, 0);
  const overspent = input.pots
    .filter((pot) => pot.balance < 0)
    .map((pot) => ({ potId: pot.potId, amount: -pot.balance }))
    .sort((a, b) => b.amount - a.amount || a.potId - b.potId);
  return { available: balance + input.used, balance, shortfall: Math.max(0, sum(overspent) - balance), overspent };
}

/** What really came in and went to the fixed costs and the buffer account in a termijn. */
export interface TermFlows {
  income: number;
  fixed: number;
  buffer: number;
}

/**
 * The plan's money in `term` on the current account: `changes` in the balance plus what is still planned. An
 * occurrence counts in the termijn of its planned day, also when the bank was early or late; a refund in that of the
 * payment it is for (the day after), so the two cancel out.
 */
export function termFlows(
  term: Period,
  input: { changes: Change[]; additions: Movement[]; deductions: Movement[]; toPay: ToPay[]; toFixed: number; toBuffer: number },
): TermFlows {
  const within = (item: { day: number }) => item.day >= term.start && item.day <= term.end;
  const changes = (...kinds: Change["kind"][]) =>
    sum(
      input.changes.filter((change) => {
        const day = change.plan?.day ?? change.day;
        return kinds.includes(change.kind) && within({ day: change.kind === "refund" ? day + 1 : day });
      }),
    );
  const planned = (items: Movement[], kind: Movement["kind"]) => sum(items.filter((item) => item.kind === kind && within(item)));
  return {
    income: changes("income") + planned(input.additions, "income"),
    fixed:
      planned(input.deductions, "transfer") +
      sum(input.toPay.filter(within)) +
      input.toFixed -
      changes("transfer", "refund", "expense", "unplannedTransfer"),
    buffer: planned(input.deductions, "buffer") + input.toBuffer - changes("toBuffer", "toPot"),
  };
}

/** Why `available` isn't the planned amount. `start`: what the termijn began with and everything not named. */
export type LeftoverReason = "income" | "fixed" | "pots" | "oneOff" | "savings" | "cash" | "otherTerm" | "start";

/**
 * The differences between the plan's leftover per termijn and the real `available`, zero ones left out; they add up
 * exactly. Positive = more available than planned.
 */
export function leftoverReasons(input: {
  available: number;
  /** Averages per termijn (`TermBudget`); `pots` running and saving. */
  plan: { income: number; fixed: number; pots: number; toDivide: number };
  flows: TermFlows;
  /** Budgets of the running pots this termijn. */
  running: number;
  oneOff: number;
  /** From savings − to savings. */
  savings: number;
  /** Deposited − withdrawn + paid with cash: cash spendings don't touch the account. */
  cash: number;
  /** Spendings counting in this termijn but paid before it − the other way round. */
  otherTerm: number;
}): { reason: LeftoverReason; amount: number }[] {
  const { plan, flows } = input;
  const named: { reason: LeftoverReason; amount: number }[] = [
    { reason: "income", amount: flows.income - plan.income },
    { reason: "fixed", amount: plan.fixed - flows.fixed },
    { reason: "pots", amount: plan.pots - input.running - flows.buffer },
    { reason: "oneOff", amount: input.oneOff },
    { reason: "savings", amount: input.savings },
    { reason: "cash", amount: input.cash },
    { reason: "otherTerm", amount: input.otherTerm },
  ];
  return [...named, { reason: "start" as const, amount: input.available - plan.toDivide - sum(named) }].filter((item) => item.amount !== 0);
}
