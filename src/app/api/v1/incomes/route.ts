import { incomeCreate } from "@/lib/finance/schemas";
import { repository } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return await handle(request, async () => json(await repository.listIncomes()));
}

export async function POST(request: Request) {
  return await handle(request, async () =>
    json(await repository.createIncome(incomeCreate.parse(await readJson(request))), 201),
  );
}
