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

async function run(action: string, fn: () => Promise<unknown>, message?: string): Promise<ActionResult> {
  try {
    await fn();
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
  return await run("saveIncome", async () =>
    id === null
      ? await repository.createIncome(incomeCreate.parse(input))
      : await repository.updateIncome(id, incomePatch.parse(input), today()),
  );
}

export async function deleteIncome(id: number) {
  return await run("deleteIncome", async () => await repository.deleteIncome(id));
}

export async function saveExpense(id: number | null, input: unknown) {
  return await run("saveExpense", async () =>
    id === null
      ? await repository.createExpense(expenseCreate.parse(input))
      : await repository.updateExpense(id, expensePatch.parse(input), today()),
  );
}

export async function deleteExpense(id: number) {
  return await run("deleteExpense", async () => await repository.deleteExpense(id));
}

export async function saveSettings(input: unknown) {
  return await run("saveSettings", async () => await repository.putSettings(settingsSchema.parse(input)), "Opgeslagen");
}

/** Saves a checkpoint; the message says how far off the expected balance was. */
export async function addBalance(input: unknown) {
  let message = "Checkpoint opgeslagen";
  const result = await run("addBalance", async () => {
    const saved = await repository.createBalance(balanceCreate.parse(input), today());
    const day = parseDay(saved.date);
    const checked = (await repository
      .reconcile(saved.account, saved.savingsAccountId, day, day, today()))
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
  return await run("deleteBalance", async () => await repository.deleteBalance(id));
}

export async function saveSpending(id: number | null, input: unknown) {
  return await run("saveSpending", async () =>
    id === null
      ? await repository.createSpending(spendingCreate.parse(input), today())
      : await repository.updateSpending(id, spendingPatch.parse(input)),
  );
}

export async function deleteSpending(id: number) {
  return await run("deleteSpending", async () => await repository.deleteSpending(id));
}

export async function saveDebt(id: number | null, input: unknown) {
  return await run("saveDebt", async () =>
    id === null ? await repository.createDebt(debtCreate.parse(input), today()) : await repository.updateDebt(id, debtPatch.parse(input), today()),
  );
}

export async function deleteDebt(id: number) {
  return await run("deleteDebt", async () => await repository.deleteDebt(id));
}

export async function saveOneOffIncome(id: number | null, input: unknown) {
  return await run("saveOneOffIncome", async () =>
    id === null
      ? await repository.createOneOffIncome(oneOffIncomeCreate.parse(input), today())
      : await repository.updateOneOffIncome(id, oneOffIncomePatch.parse(input)),
  );
}

export async function deleteOneOffIncome(id: number) {
  return await run("deleteOneOffIncome", async () => await repository.deleteOneOffIncome(id));
}

/** Returns the outing's id, so a form can select an outing it just created. */
export async function saveOuting(id: number | null, input: unknown): Promise<ActionResult & { id?: number }> {
  let saved: number | undefined;
  const result = await run("saveOuting", async () => {
    saved = (
      id === null ? await repository.createOuting(outingCreate.parse(input)) : await repository.updateOuting(id, outingPatch.parse(input))
    ).id;
  });
  return result.ok ? { ...result, id: saved } : result;
}

/** With `redirectTo` (an outings page), navigates there once deleted, e.g. away from the outing's own page. */
export async function deleteOuting(id: number, redirectTo?: string) {
  const result = await run("deleteOuting", async () => await repository.deleteOuting(id));
  if (result.ok && redirectTo?.startsWith("/uitgaven/uitjes")) redirect(redirectTo);
  return result;
}

export async function saveCounterparty(id: number | null, input: unknown) {
  return await run("saveCounterparty", async () =>
    id === null
      ? await repository.createCounterparty(counterpartyCreate.parse(input))
      : await repository.updateCounterparty(id, counterpartyPatch.parse(input)),
  );
}

export async function deleteCounterparty(id: number) {
  return await run("deleteCounterparty", async () => await repository.deleteCounterparty(id));
}

export async function saveCategory(id: number | null, input: unknown) {
  return await run("saveCategory", async () =>
    id === null
      ? await repository.createCategory(categoryCreate.parse(input))
      : await repository.updateCategory(id, categoryPatch.parse(input)),
  );
}

export async function deleteCategory(id: number) {
  return await run("deleteCategory", async () => await repository.deleteCategory(id));
}

/** Returns the scenario's id, so the switch can select one it just created. */
export async function saveScenario(id: number | null, input: unknown): Promise<ActionResult & { id?: number }> {
  let saved: number | undefined;
  const result = await run("saveScenario", async () => {
    saved = (
      id === null
        ? await repository.createScenario(scenarioCreate.parse(input))
        : await repository.updateScenario(id, scenarioPatch.parse(input))
    ).id;
  });
  return result.ok ? { ...result, id: saved } : result;
}

export async function deleteScenario(id: number) {
  return await run("deleteScenario", async () => await repository.deleteScenario(id));
}

/** On an existing account, a changed `balance` is saved as a new checkpoint. */
export async function saveSavingsAccount(
  id: number | null,
  input: unknown,
  balance?: { amount: number; date: string },
) {
  return await run("saveSavingsAccount", async () => {
    if (id === null) return await repository.createSavingsAccount(savingsAccountCreate.parse(input), today());
    const patch = savingsAccountPatch.parse(input);
    const current = (await repository.getSavingsAccount(id)).balance;
    if (balance && (current?.amount !== balance.amount || current.date !== balance.date)) {
      await repository.createBalance(
        balanceCreate.parse({ account: "savings", savingsAccountId: id, amount: balance.amount, date: balance.date }),
        today(),
      );
    }
    return await repository.updateSavingsAccount(id, patch);
  }, "Opgeslagen");
}

export async function deleteSavingsAccount(id: number) {
  return await run("deleteSavingsAccount", async () => await repository.deleteSavingsAccount(id));
}

export async function addSavingsTransfer(input: unknown) {
  return await run("addSavingsTransfer", async () => await repository.createSavingsTransfer(savingsTransferCreate.parse(input), today()), "Overboeking opgeslagen");
}

export async function deleteSavingsTransfer(id: number) {
  return await run("deleteSavingsTransfer", async () => await repository.deleteSavingsTransfer(id));
}

export async function savePot(id: number | null, input: unknown) {
  return await run("savePot",
    async () => (id === null ? await repository.createPot(potCreate.parse(input), today()) : await repository.updatePot(id, potPatch.parse(input), today())),
    "Opgeslagen",
  );
}

/** Its spendings stay, without pot. */
export async function deletePot(id: number) {
  return await run("deletePot", async () => await repository.deletePot(id));
}

/** Bulk assign spendings without a pot; `apply: false` only previews (`assigned` lists the matches either way). */
export async function assignPot(input: unknown): Promise<ActionResult & { assigned?: PotAssignResult }> {
  let assigned: PotAssignResult | undefined;
  const result = await run("assignPot", async () => (assigned = await repository.assignPot(potAssign.parse(input))));
  if (!result.ok || !assigned) return result;
  return { ...result, message: assigned.applied ? `${assigned.count} uitgaven toegewezen` : undefined, assigned };
}

/** A top-up of a saving pot: money from the current to the buffer account. */
export async function savePotTopUp(id: number | null, input: unknown) {
  return await run("savePotTopUp",
    async () =>
      id === null
        ? await repository.createPotTopUp(potTopUpCreate.parse(input), today())
        : await repository.updatePotTopUp(id, potTopUpPatch.parse(input), today()),
    "Bijstorting opgeslagen",
  );
}

/** Its statement lines count as not booked again. */
export async function deletePotTopUp(id: number) {
  return await run("deletePotTopUp", async () => await repository.deletePotTopUp(id));
}

/** Only `potsFrom` (YYYY-MM-DD or null); the other settings stay. */
export async function savePotsFrom(potsFrom: string | null) {
  return await run("savePotsFrom",
    async () => await repository.putSettings(settingsSchema.parse({ transfers: (await repository.getSettings()).transfers, potsFrom })),
    "Opgeslagen",
  );
}

/** Only `leftoverAccountId` (savings account for "Over", or null); the other settings stay. */
export async function saveLeftoverAccount(leftoverAccountId: number | null) {
  return await run("saveLeftoverAccount",
    async () => await repository.putSettings(settingsSchema.parse({ transfers: (await repository.getSettings()).transfers, leftoverAccountId })),
    "Opgeslagen",
  );
}

export async function addBufferWithdrawal(input: unknown) {
  return await run("addBufferWithdrawal",
    async () => await repository.createBufferWithdrawal(bufferWithdrawalCreate.parse(input), today()),
    "Overboeking opgeslagen",
  );
}

export async function deleteBufferWithdrawal(id: number) {
  return await run("deleteBufferWithdrawal", async () => await repository.deleteBufferWithdrawal(id));
}

/** A withdrawal (into cash), a deposit (cash back on the current account) or a set (correction to the counted amount). */
export async function addCashMovement(input: unknown) {
  return await run("addCashMovement", async () => await repository.createCashMovement(cashMovementCreate.parse(input), today()), "Opgeslagen");
}

/** Its statement lines count as not booked again. */
export async function deleteCashMovement(id: number) {
  return await run("deleteCashMovement", async () => await repository.deleteCashMovement(id));
}
