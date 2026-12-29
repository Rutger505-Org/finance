import { summarizeAccount } from "@/lib/finance/savings";
import { savingsAccountPatch } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, type IdContext, json, noContent, parseId, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: IdContext) {
  return await handle(request, async () => {
    const account = await repository.getSavingsAccount(parseId((await params).id));
    return json({ ...account, summary: summarizeAccount(account, today()) });
  });
}

export async function PATCH(request: Request, { params }: IdContext) {
  return await handle(request, async () => {
    const id = parseId((await params).id);
    return json(await repository.updateSavingsAccount(id, savingsAccountPatch.parse(await readJson(request))));
  });
}

export async function DELETE(request: Request, { params }: IdContext) {
  return await handle(request, async () => {
    await repository.deleteSavingsAccount(parseId((await params).id));
    return noContent();
  });
}
