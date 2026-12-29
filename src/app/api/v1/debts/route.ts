import { debtCreate, debtFilter } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(request, () => {
    const params = Object.fromEntries(new URL(request.url).searchParams);
    return json(repository.listDebts(debtFilter.parse(params)));
  });
}

export function POST(request: Request) {
  return handle(request, async () =>
    json(repository.createDebt(debtCreate.parse(await readJson(request)), today()), 201),
  );
}
