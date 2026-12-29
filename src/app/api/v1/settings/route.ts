import { settingsSchema } from "@/lib/finance/schemas";
import { repository } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return await handle(request, async () => json(await repository.getSettings()));
}

export async function PUT(request: Request) {
  return await handle(request, async () => json(await repository.putSettings(settingsSchema.parse(await readJson(request)))));
}
