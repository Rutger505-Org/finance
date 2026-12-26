import { configSchema } from "@/lib/finance/schemas";
import { repository, today } from "@/server/finance";
import { handle, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(request, () => json(repository.getConfig()));
}

export function PUT(request: Request) {
  return handle(request, async () => {
    repository.replaceConfig(configSchema.parse(await readJson(request)), today());
    return json(repository.getConfig());
  });
}
