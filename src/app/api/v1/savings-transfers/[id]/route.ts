import { repository } from "@/server/finance";
import { handle, type IdContext, noContent, parseId } from "@/server/http";

export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: IdContext) {
  return await handle(request, async () => {
    await repository.deleteSavingsTransfer(parseId((await params).id));
    return noContent();
  });
}
