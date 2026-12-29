"use server";

import {
  balanceCreate,
  bufferWithdrawalCreate,
  cashMovementCreate,
  categoryCreate,
  categoryPatch,
  counterpartyCreate,
  counterpartyPatch,
  debtCreate,
  debtPatch,
  expenseCreate,
  expensePatch,
  formatIssues,
  incomeCreate,
  incomePatch,
  oneOffIncomeCreate,
  oneOffIncomePatch,
  outingCreate,
  outingPatch,
  potAssign,
  potCreate,
  potPatch,
  potTopUpCreate,
  potTopUpPatch,
  savingsAccountCreate,
  savingsAccountPatch,
  savingsTransferCreate,
  scenarioCreate,
  scenarioPatch,
  settingsSchema,
  spendingCreate,
  spendingPatch,
  type Issue,
  type PotAssignResult,
} from "@/lib/finance/schemas";
import { parseDay } from "@/lib/finance/dates";
import { money } from "@/lib/format";
import { repository, today } from "@/server/finance";
import { logFailure } from "@/server/failure";
import { HttpError } from "@/server/http-error";
import { logger } from "@/server/log";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ZodError } from "zod";

export type ActionResult =
  | { ok: true; message?: string }
  | { ok: false; error: string; issues?: Issue[] };

const log = logger("actions");

function run(action: string, fn: () => unknown, message?: string): ActionResult {
  try {
    fn();
  } catch (error) {
    logFailure(log, { action }, error);
    if (error instanceof ZodError) {
      return { ok: false, error: "Ongeldige invoer", issues: formatIssues(error) };
    }
    if (error instanceof HttpError) return { ok: false, error: error.message };
    return { ok: false, error: "Er ging iets mis" };
  }
  revalidatePath("/", "layout");
  return { ok: true, message };
}

export async function saveIncome(id: number | null, input: unknown) {
  return run("saveIncome", () =>
    id === null
      ? repository.createIncome(incomeCreate.parse(input))
      : repository.updateIncome(id, incomePatch.parse(input), today()),
  );
}

export async function deleteIncome(id: number) {
  return run("deleteIncome", () => repository.deleteIncome(id));
}

export async function saveExpense(id: number | null, input: unknown) {
  return run("saveExpense", () =>
    id === null
      ? repository.createExpense(expenseCreate.parse(input))
      : repository.updateExpense(id, expensePatch.parse(input), today()),
  );
}

export async function deleteExpense(id: number) {
  return run("deleteExpense", () => repository.deleteExpense(id));
}

export async function saveSettings(input: unknown) {
  return run("saveSettings", () => repository.putSettings(settingsSchema.parse(input)), "Opgeslagen");
}

/** Saves a checkpoint; the message says how far off the expected balance was. */
export async function addBalance(input: unknown) {
  let message = "Checkpoint opgeslagen";
  const result = run("addBalance", () => {
    const saved = repository.createBalance(balanceCreate.parse(input), today());
    const day = parseDay(saved.date);
    const checked = repository
      .reconcile(saved.account, saved.savingsAccountId, day, day, today())
      .checkpoints.find((checkpoint) => checkpoint.id === saved.id);
    if (checked?.difference != null) {
      message =
        checked.difference === 0
          ? "Checkpoint opgeslagen: precies wat verwacht werd"
          : `Checkpoint opgeslagen: ${money(Math.abs(checked.difference))} ${checked.difference > 0 ? "meer" : "minder"} dan verwacht (${money(checked.expected!)})`;
    }
  });
  return result.ok ? { ...result, message } : result;
}

export async function deleteBalance(id: number) {
  return run("deleteBalance", () => repository.deleteBalance(id));
}

export async function saveSpending(id: number | null, input: unknown) {
  return run("saveSpending", () =>
    id === null
      ? repository.createSpending(spendingCreate.parse(input), today())
      : repository.updateSpending(id, spendingPatch.parse(input)),
  );
}

export async function deleteSpending(id: number) {
  return run("deleteSpending", () => repository.deleteSpending(id));
}

export async function saveDebt(id: number | null, input: unknown) {
  return run("saveDebt", () =>
    id === null ? repository.createDebt(debtCreate.parse(input), today()) : repository.updateDebt(id, debtPatch.parse(input), today()),
  );
}

export async function deleteDebt(id: number) {
  return run("deleteDebt", () => repository.deleteDebt(id));
}

export async function saveOneOffIncome(id: number | null, input: unknown) {
  return run("saveOneOffIncome", () =>
    id === null
      ? repository.createOneOffIncome(oneOffIncomeCreate.parse(input), today())
      : repository.updateOneOffIncome(id, oneOffIncomePatch.parse(input)),
  );
}

export async function deleteOneOffIncome(id: number) {
  return run("deleteOneOffIncome", () => repository.deleteOneOffIncome(id));
}

/** Returns the outing's id, so a form can select an outing it just created. */
export async function saveOuting(id: number | null, input: unknown): Promise<ActionResult & { id?: number }> {
  let saved: number | undefined;
  const result = run("saveOuting", () => {
    saved = (
      id === null ? repository.createOuting(outingCreate.parse(input)) : repository.updateOuting(id, outingPatch.parse(input))
    ).id;
  });
  return result.ok ? { ...result, id: saved } : result;
}

/** With `redirectTo` (an outings page), navigates there once deleted, e.g. away from the outing's own page. */
export async function deleteOuting(id: number, redirectTo?: string) {
  const result = run("deleteOuting", () => repository.deleteOuting(id));
  if (result.ok && redirectTo?.startsWith("/uitgaven/uitjes")) redirect(redirectTo);
  return result;
}

export async function saveCounterparty(id: number | null, input: unknown) {
  return run("saveCounterparty", () =>
    id === null
      ? repository.createCounterparty(counterpartyCreate.parse(input))
      : repository.updateCounterparty(id, counterpartyPatch.parse(input)),
  );
}

export async function deleteCounterparty(id: number) {
  return run("deleteCounterparty", () => repository.deleteCounterparty(id));
}

export async function saveCategory(id: number | null, input: unknown) {
  return run("saveCategory", () =>
    id === null
      ? repository.createCategory(categoryCreate.parse(input))
      : repository.updateCategory(id, categoryPatch.parse(input)),
  );
}

export async function deleteCategory(id: number) {
  return run("deleteCategory", () => repository.deleteCategory(id));
}

/** Returns the scenario's id, so the switch can select one it just created. */
export async function saveScenario(id: number | null, input: unknown): Promise<ActionResult & { id?: number }> {
  let saved: number | undefined;
  const result = run("saveScenario", () => {
    saved = (
      id === null
        ? repository.createScenario(scenarioCreate.parse(input))
        : repository.updateScenario(id, scenarioPatch.parse(input))
    ).id;
  });
  return result.ok ? { ...result, id: saved } : result;
}

export async function deleteScenario(id: number) {
  return run("deleteScenario", () => repository.deleteScenario(id));
}

/** On an existing account, a changed `balance` is saved as a new checkpoint. */
export async function saveSavingsAccount(
  id: number | null,
  input: unknown,
  balance?: { amount: number; date: string },
) {
  return run("saveSavingsAccount", () => {
    if (id === null) return repository.createSavingsAccount(savingsAccountCreate.parse(input), today());
    const patch = savingsAccountPatch.parse(input);
    const current = repository.getSavingsAccount(id).balance;
    if (balance && (current?.amount !== balance.amount || current.date !== balance.date)) {
      repository.createBalance(
        balanceCreate.parse({ account: "savings", savingsAccountId: id, amount: balance.amount, date: balance.date }),
        today(),
      );
    }
    return repository.updateSavingsAccount(id, patch);
  }, "Opgeslagen");
}

export async function deleteSavingsAccount(id: number) {
  return run("deleteSavingsAccount", () => repository.deleteSavingsAccount(id));
}

export async function addSavingsTransfer(input: unknown) {
  return run("addSavingsTransfer", () => repository.createSavingsTransfer(savingsTransferCreate.parse(input), today()), "Overboeking opgeslagen");
}

export async function deleteSavingsTransfer(id: number) {
  return run("deleteSavingsTransfer", () => repository.deleteSavingsTransfer(id));
}

export async function savePot(id: number | null, input: unknown) {
  return run("savePot",
    () => (id === null ? repository.createPot(potCreate.parse(input), today()) : repository.updatePot(id, potPatch.parse(input), today())),
    "Opgeslagen",
  );
}

/** Its spendings stay, without pot. */
export async function deletePot(id: number) {
  return run("deletePot", () => repository.deletePot(id));
}

/** Bulk assign spendings without a pot; `apply: false` only previews (`assigned` lists the matches either way). */
export async function assignPot(input: unknown): Promise<ActionResult & { assigned?: PotAssignResult }> {
  let assigned: PotAssignResult | undefined;
  const result = run("assignPot", () => (assigned = repository.assignPot(potAssign.parse(input))));
  if (!result.ok || !assigned) return result;
  return { ...result, message: assigned.applied ? `${assigned.count} uitgaven toegewezen` : undefined, assigned };
}

/** A top-up of a saving pot: money from the current to the buffer account. */
export async function savePotTopUp(id: number | null, input: unknown) {
  return run("savePotTopUp",
    () =>
      id === null
        ? repository.createPotTopUp(potTopUpCreate.parse(input), today())
        : repository.updatePotTopUp(id, potTopUpPatch.parse(input), today()),
    "Bijstorting opgeslagen",
  );
}

/** Its statement lines count as not booked again. */
export async function deletePotTopUp(id: number) {
  return run("deletePotTopUp", () => repository.deletePotTopUp(id));
}

/** Only `potsFrom` (YYYY-MM-DD or null); the other settings stay. */
export async function savePotsFrom(potsFrom: string | null) {
  return run("savePotsFrom",
    () => repository.putSettings(settingsSchema.parse({ transfers: repository.getSettings().transfers, potsFrom })),
    "Opgeslagen",
  );
}

/** Only `leftoverAccountId` (savings account for "Over", or null); the other settings stay. */
export async function saveLeftoverAccount(leftoverAccountId: number | null) {
  return run("saveLeftoverAccount",
    () => repository.putSettings(settingsSchema.parse({ transfers: repository.getSettings().transfers, leftoverAccountId })),
    "Opgeslagen",
  );
}

export async function addBufferWithdrawal(input: unknown) {
  return run("addBufferWithdrawal",
    () => repository.createBufferWithdrawal(bufferWithdrawalCreate.parse(input), today()),
    "Overboeking opgeslagen",
  );
}

export async function deleteBufferWithdrawal(id: number) {
  return run("deleteBufferWithdrawal", () => repository.deleteBufferWithdrawal(id));
}

/** A withdrawal (into cash), a deposit (cash back on the current account) or a set (correction to the counted amount). */
export async function addCashMovement(input: unknown) {
  return run("addCashMovement", () => repository.createCashMovement(cashMovementCreate.parse(input), today()), "Opgeslagen");
}

/** Its statement lines count as not booked again. */
export async function deleteCashMovement(id: number) {
  return run("deleteCashMovement", () => repository.deleteCashMovement(id));
}
