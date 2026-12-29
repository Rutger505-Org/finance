import { debtPatch } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, type IdContext, json, noContent, parseId, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: IdContext) {
  return await handle(request, async () => json(await repository.getDebt(parseId((await params).id))));
}

export async function PATCH(request: Request, { params }: IdContext) {
  return await handle(request, async () => {
    const id = parseId((await params).id);
    return json(await repository.updateDebt(id, debtPatch.parse(await readJson(request)), today()));
  });
}

export async function DELETE(request: Request, { params }: IdContext) {
  return await handle(request, async () => {
    await repository.deleteDebt(parseId((await params).id));
    return noContent();
  });
}
