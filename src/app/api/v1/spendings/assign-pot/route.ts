import { potAssign } from "@/lib/finance/schemas";
import { repository } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

/** Bulk assign spendings without a pot (by category, outing, period); `apply: false` previews. */
export function POST(request: Request) {
  return handle(request, async () => json(repository.assignPot(potAssign.parse(await readJson(request)))));
}
