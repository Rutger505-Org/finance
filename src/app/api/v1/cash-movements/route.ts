import { cashMovementCreate, cashMovementFilter } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return await handle(request, async () => {
    const params = Object.fromEntries(new URL(request.url).searchParams);
    return json(await repository.listCashMovements(cashMovementFilter.parse(params)));
  });
}

export async function POST(request: Request) {
  return await handle(request, async () =>
    json(await repository.createCashMovement(cashMovementCreate.parse(await readJson(request)), today()), 201),
  );
}
