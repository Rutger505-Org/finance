import { counterpartyCreate } from "@/lib/finance/schemas";
import { repository } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return await handle(request, async () => json(await repository.listCounterparties()));
}

export async function POST(request: Request) {
  return await handle(request, async () => json(await repository.createCounterparty(counterpartyCreate.parse(await readJson(request))), 201));
}
