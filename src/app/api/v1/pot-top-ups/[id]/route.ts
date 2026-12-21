import { potTopUpPatch } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, type IdContext, json, noContent, parseId, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export function GET(_request: Request, { params }: IdContext) {
  return handle(async () => json(repository.getPotTopUp(parseId((await params).id))));
}

export function PATCH(request: Request, { params }: IdContext) {
  return handle(async () => {
    const id = parseId((await params).id);
    return json(repository.updatePotTopUp(id, potTopUpPatch.parse(await readJson(request)), today()));
  });
}

/** Its statement lines count as not booked again. */
export function DELETE(_request: Request, { params }: IdContext) {
  return handle(async () => {
    repository.deletePotTopUp(parseId((await params).id));
    return noContent();
  });
}
