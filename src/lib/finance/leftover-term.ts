/**
 * "Over" shown like a running pot for the current termijn: its planned amount, minus what pots were overspent (Over pays
 * for that first: a running pot over its budget, a saving pot that was empty), minus the spendings without a pot. Like
 * every running pot it is a budget, not money set apart: when the account holds more or less than the pots and Over
 * together say, that is `difference`, apart from Over itself. All amounts cents.
 */

const sum = (items: { amount: number }[]) => items.reduce((total, item) => total + item.amount, 0);

export interface LeftoverTerm {
  /** The plan's leftover per termijn. */
  planned: number;
  /** planned − Σ overspent: the budget for spendings without a pot; negative when the pots took more than all of it. */
  available: number;
  /** available − used. */
  balance: number;
  /** funds − what the running pots (an overspent one nothing) and Over have left: negative = the account holds less than they say. */
  difference: number;
  /** What the account holds once every running pot has its money: what of Over is really there; never below 0. */
  covered: number;
  /** What the account misses for the running pots alone (Over not counted); 0 when they are covered. */
  shortfall: number;
  /** The overspent pots, most first; `amount` positive. */
  overspent: { potId: number; amount: number }[];
}

/**
 * `planned`: the plan's leftover per termijn. `funds`: on the current account for running pots and Over today (free to
 * spend − `toBuffer` − `toFixed`, and what moved after the balance). `pots`: what each running pot has left of the
 * termijn, and for a saving pot minus what it couldn't pay itself this termijn. `used`: spendings without a pot counting in the termijn, open debts included, as the pots count theirs.
 */
export function leftoverTerm(input: {
  planned: number;
  funds: number;
  pots: { potId: number; balance: number }[];
  used: number;
}): LeftoverTerm {
  const overspent = input.pots
    .filter((pot) => pot.balance < 0)
    .map((pot) => ({ potId: pot.potId, amount: -pot.balance }))
    .sort((a, b) => b.amount - a.amount || a.potId - b.potId);
  const available = input.planned - sum(overspent);
  const balance = available - input.used;
  const beyondPots = input.funds - input.pots.reduce((total, pot) => total + Math.max(0, pot.balance), 0);
  return {
    planned: input.planned,
    available,
    balance,
    difference: beyondPots - balance,
    covered: Math.max(0, beyondPots),
    shortfall: Math.max(0, -beyondPots),
    overspent,
  };
}
