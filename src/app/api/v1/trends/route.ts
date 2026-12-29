import { trendsFilter } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, json } from "@/server/http";

export const dynamic = "force-dynamic";

/** A termijn and week against earlier ones, in total, day to day and per pot, plus suggested pot amounts. */
export async function GET(request: Request) {
  return await handle(request, async () => json(await repository.trends(today(), trendsFilter.parse(Object.fromEntries(new URL(request.url).searchParams)))));
}
