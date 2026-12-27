import { cashMovementCreate, cashMovementFilter } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(request, () => {
    const params = Object.fromEntries(new URL(request.url).searchParams);
    return json(repository.listCashMovements(cashMovementFilter.parse(params)));
  });
}

export function POST(request: Request) {
  return handle(request, async () =>
    json(repository.createCashMovement(cashMovementCreate.parse(await readJson(request)), today()), 201),
  );
}
