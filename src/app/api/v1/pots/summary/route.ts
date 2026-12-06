import { repository, today } from "@/server/finance";
import { handle, json } from "@/server/http";

export const dynamic = "force-dynamic";

/** Every pot with its balance and history per termijn, and the buffer account's totals. */
export function GET() {
  return handle(() => json(repository.potsSummary(today())));
}
