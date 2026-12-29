import { bufferWithdrawalCreate, bufferWithdrawalFilter } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return await handle(request, async () => {
    const params = Object.fromEntries(new URL(request.url).searchParams);
    return json(await repository.listBufferWithdrawals(bufferWithdrawalFilter.parse(params)));
  });
}

export async function POST(request: Request) {
  return await handle(request, async () =>
    json(await repository.createBufferWithdrawal(bufferWithdrawalCreate.parse(await readJson(request)), today()), 201),
  );
}
