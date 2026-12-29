import { potPatch } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, type IdContext, json, noContent, parseId, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: IdContext) {
  return await handle(request, async () => json(await repository.getPot(parseId((await params).id))));
}

export async function PATCH(request: Request, { params }: IdContext) {
  return await handle(request, async () => {
    const id = parseId((await params).id);
    return json(await repository.updatePot(id, potPatch.parse(await readJson(request)), today()));
  });
}

/** Its spendings stay, without pot. */
export async function DELETE(request: Request, { params }: IdContext) {
  return await handle(request, async () => {
    await repository.deletePot(parseId((await params).id));
    return noContent();
  });
}
