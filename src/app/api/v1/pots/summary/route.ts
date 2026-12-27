import { parseDay } from "@/lib/finance/dates";
import { potsSummaryFilter } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, json } from "@/server/http";

export const dynamic = "force-dynamic";

/** Every pot with its balance, planned vs spent per termijn and week, and the buffer account's totals. */
export function GET(request: Request) {
  return handle(request, () => {
    const { date } = potsSummaryFilter.parse(Object.fromEntries(new URL(request.url).searchParams));
    return json(repository.potsSummary(today(), date === undefined ? undefined : parseDay(date)));
  });
}
