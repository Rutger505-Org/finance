import { scenarioPatch } from "@/lib/finance/schemas";
import { repository } from "@/server/finance";
import { handle, type IdContext, json, noContent, parseId, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: IdContext) {
  return await handle(request, async () => {
    const id = parseId((await params).id);
    return json(await repository.updateScenario(id, scenarioPatch.parse(await readJson(request))));
  });
}

export async function DELETE(request: Request, { params }: IdContext) {
  return await handle(request, async () => {
    await repository.deleteScenario(parseId((await params).id));
    return noContent();
  });
}
