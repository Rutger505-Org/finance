import { potCreate } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return await handle(request, async () => json(await repository.listPots()));
}

export async function POST(request: Request) {
  return await handle(request, async () => json(await repository.createPot(potCreate.parse(await readJson(request)), today()), 201));
}
