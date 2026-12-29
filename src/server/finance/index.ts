import "server-only";

import { env } from "@/env";
import { todayIn } from "@/lib/finance/dates";
import { db } from "@/server/db";
import { createRepository } from "./repository";

export const repository = createRepository(db);

export function today() {
  return todayIn(env.TIME_ZONE);
}

/** Whether to show the buffer account: once there are pots, its IBAN is set or it has a checkpoint. */
export async function hasBufferAccount(): Promise<boolean> {
  return (
    (await repository.listPots()).length > 0 ||
    Boolean((await repository.getSettings()).bufferIban) ||
    (await repository.listBalances({ account: "buffer", limit: 1 })).length > 0
  );
}
