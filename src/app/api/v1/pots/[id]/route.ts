import { potPatch } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, type IdContext, json, noContent, parseId, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export function GET(request: Request, { params }: IdContext) {
  return handle(request, async () => json(repository.getPot(parseId((await params).id))));
}

export function PATCH(request: Request, { params }: IdContext) {
  return handle(request, async () => {
    const id = parseId((await params).id);
    return json(repository.updatePot(id, potPatch.parse(await readJson(request)), today()));
  });
}

/** Its spendings stay, without pot. */
export function DELETE(request: Request, { params }: IdContext) {
  return handle(request, async () => {
    repository.deletePot(parseId((await params).id));
    return noContent();
  });
}
