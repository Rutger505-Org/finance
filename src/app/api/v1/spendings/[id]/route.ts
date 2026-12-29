import { spendingPatch } from "@/lib/finance/schemas";
import { repository } from "@/server/finance";
import { handle, type IdContext, json, noContent, parseId, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: IdContext) {
  return await handle(request, async () => json(await repository.getSpending(parseId((await params).id))));
}

export async function PATCH(request: Request, { params }: IdContext) {
  return await handle(request, async () => {
    const id = parseId((await params).id);
    return json(await repository.updateSpending(id, spendingPatch.parse(await readJson(request))));
  });
}

export async function DELETE(request: Request, { params }: IdContext) {
  return await handle(request, async () => {
    await repository.deleteSpending(parseId((await params).id));
    return noContent();
  });
}
