import { summarizeAccount } from "@/lib/finance/savings";
import { savingsAccountCreate } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return await handle(request, async () =>
    json((await repository.listSavingsAccounts()).map((account) => ({ ...account, summary: summarizeAccount(account, today()) }))),
  );
}

export async function POST(request: Request) {
  return await handle(request, async () =>
    json(await repository.createSavingsAccount(savingsAccountCreate.parse(await readJson(request)), today()), 201),
  );
}
