import { repository } from "@/server/finance";
import { handle, type IdContext, noContent, parseId } from "@/server/http";

export const dynamic = "force-dynamic";

/** Its statement lines count as not booked again. */
export function DELETE(_request: Request, { params }: IdContext) {
  return handle(async () => {
    repository.deleteBufferWithdrawal(parseId((await params).id));
    return noContent();
  });
}
