import { expenseCreate } from "@/lib/finance/schemas";
import { repository } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return await handle(request, async () => json(await repository.listExpenses()));
}

export async function POST(request: Request) {
  return await handle(request, async () =>
    json(await repository.createExpense(expenseCreate.parse(await readJson(request))), 201),
  );
}
