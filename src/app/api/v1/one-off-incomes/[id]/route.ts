import { oneOffIncomePatch } from "@/lib/finance/schemas";
import { repository } from "@/server/finance";
import { handle, type IdContext, json, noContent, parseId, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export function GET(request: Request, { params }: IdContext) {
  return handle(request, async () => json(repository.getOneOffIncome(parseId((await params).id))));
}

export function PATCH(request: Request, { params }: IdContext) {
  return handle(request, async () => {
    const id = parseId((await params).id);
    return json(repository.updateOneOffIncome(id, oneOffIncomePatch.parse(await readJson(request))));
  });
}

export function DELETE(request: Request, { params }: IdContext) {
  return handle(request, async () => {
    repository.deleteOneOffIncome(parseId((await params).id));
    return noContent();
  });
}
