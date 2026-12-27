import { potCreate } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(request, () => json(repository.listPots()));
}

export function POST(request: Request) {
  return handle(request, async () => json(repository.createPot(potCreate.parse(await readJson(request)), today()), 201));
}
