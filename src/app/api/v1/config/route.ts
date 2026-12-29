import { configSchema } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return await handle(request, async () => json(await repository.getConfig()));
}

export async function PUT(request: Request) {
  return await handle(request, async () => {
    await repository.replaceConfig(configSchema.parse(await readJson(request)), today());
    return json(await repository.getConfig());
  });
}
