import { balanceAccountSchema, balanceCreate } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";
import { z } from "zod";

export const dynamic = "force-dynamic";

const query = z.object({
  account: balanceAccountSchema.optional(),
  savingsAccountId: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
});

export async function GET(request: Request) {
  return await handle(request, async () => {
    const params = new URL(request.url).searchParams;
    const filter = query.parse({
      account: params.get("account") ?? undefined,
      savingsAccountId: params.get("savingsAccountId") ?? undefined,
      limit: params.get("limit") ?? undefined,
    });
    return json(await repository.listBalances(filter));
  });
}

export async function POST(request: Request) {
  return await handle(request, async () =>
    json(await repository.createBalance(balanceCreate.parse(await readJson(request)), today()), 201),
  );
}
