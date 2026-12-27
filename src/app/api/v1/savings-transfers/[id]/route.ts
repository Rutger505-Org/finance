import { repository } from "@/server/finance";
import { handle, type IdContext, noContent, parseId } from "@/server/http";

export const dynamic = "force-dynamic";

export function DELETE(request: Request, { params }: IdContext) {
  return handle(request, async () => {
    repository.deleteSavingsTransfer(parseId((await params).id));
    return noContent();
  });
}
