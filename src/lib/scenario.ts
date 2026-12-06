/** Search param that picks the scenario on Posten (and any page that shows one). */
export const SCENARIO_PARAM = "scenario";
/** Last chosen scenario, used when the URL has none. */
export const SCENARIO_COOKIE = "scenario";

/** Where the selected scenario came from. */
export type ScenarioSource = "param" | "cookie" | "default";

/**
 * The scenario to show: the `?scenario=<id>` param, else the last chosen one (cookie), else the real one, else the
 * first. An unknown id falls through to the next source. Null only without any scenario.
 */
export function pickScenario<T extends { id: number; real: boolean }>(
  scenarios: T[],
  param: string | undefined,
  cookie: string | undefined,
): { selected: T; source: ScenarioSource } | null {
  const byId = (value: string | undefined) =>
    value === undefined || !/^\d+$/.test(value) ? undefined : scenarios.find((s) => s.id === Number(value));
  const fromParam = byId(param);
  if (fromParam) return { selected: fromParam, source: "param" };
  const fromCookie = byId(cookie);
  if (fromCookie) return { selected: fromCookie, source: "cookie" };
  const fallback = scenarios.find((s) => s.real) ?? scenarios[0];
  return fallback ? { selected: fallback, source: "default" } : null;
}
