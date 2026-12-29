import { potAssign } from "@/lib/finance/schemas";
import { repository } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

/** Bulk assign spendings without a pot (by category, outing, period); `apply: false` previews. */
export async function POST(request: Request) {
  return await handle(request, async () => json(await repository.assignPot(potAssign.parse(await readJson(request)))));
}
