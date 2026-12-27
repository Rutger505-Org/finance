import { expensePatch } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, type IdContext, json, noContent, parseId, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export function GET(request: Request, { params }: IdContext) {
  return handle(request, async () => json(repository.getExpense(parseId((await params).id))));
}

export function PATCH(request: Request, { params }: IdContext) {
  return handle(request, async () => {
    const id = parseId((await params).id);
    return json(repository.updateExpense(id, expensePatch.parse(await readJson(request)), today()));
  });
}

export function DELETE(request: Request, { params }: IdContext) {
  return handle(request, async () => {
    repository.deleteExpense(parseId((await params).id));
    return noContent();
  });
}
