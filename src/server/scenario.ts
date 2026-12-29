import { SCENARIO_COOKIE, pickScenario } from "@/lib/scenario";
import { repository } from "@/server/finance";
import { logger } from "@/server/log";
import { cookies } from "next/headers";

const log = logger("scenario");

/**
 * All scenarios and the selected one: `?scenario=<id>` (`param`), else the last chosen one (cookie, written by the
 * ScenarioPicker), else the real one.
 */
export async function selectedScenario(param?: string) {
  const scenarios = await repository.listScenarios();
  const cookie = (await cookies()).get(SCENARIO_COOKIE)?.value;
  const picked = pickScenario(scenarios, param, cookie);
  if (!picked) {
    log.error("no scenarios in the database");
    throw new Error("No scenarios");
  }
  if (param !== undefined && picked.source !== "param") {
    log.warn("unknown scenario param, falling back", { param, fallback: picked.source, id: picked.selected.id });
  } else {
    log.debug("scenario selected", { id: picked.selected.id, source: picked.source });
  }
  return { scenarios, selected: picked.selected };
}
