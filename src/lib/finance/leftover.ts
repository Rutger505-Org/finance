import type { Day } from "./dates";
import { periodAt } from "./period";
import { isSaving, potTerm, type PotInput, type PotSpending } from "./pots";
import type { Cycle } from "./schemas";

/**
 * "Over" (`Overview.current.leftover`): money on the current account without a destination, to move to the savings
 * account chosen in the settings. Free to spend minus what the running pots still hold for the rest of the termijn.
 * When a termijn ends its running pots stop holding money, so their leftovers land in "Over" too. All amounts cents.
 */

export interface PotReserve {
  potId: number;
  /** Budget of the current termijn − its spendings already off the balance; never below 0. */
  amount: number;
}

/**
 * What each running pot still holds of the termijn of `today`. `spendings` are only those already reflected in the
 * current account's balance (paid by the checkpoint): later ones haven't left the account yet, so their money stays
 * held. Overspent pots hold nothing (that money is already gone) and are left out.
 */
export function runningReserves(
  pots: (PotInput & { id: number })[],
  spendings: PotSpending[],
  cycle: Cycle | undefined,
  today: Day,
): PotReserve[] {
  const term = periodAt(cycle, today);
  return pots
    .filter((pot) => !isSaving(pot))
    .map((pot) => ({ potId: pot.id, amount: Math.max(0, potTerm(pot, spendings, cycle, today, term).balance) }))
    .filter((reserve) => reserve.amount > 0);
}
