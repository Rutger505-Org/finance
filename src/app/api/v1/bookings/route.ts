import { bookings } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return await handle(request, async () => json(await repository.book(bookings.parse(await readJson(request)), today()), 201));
}
