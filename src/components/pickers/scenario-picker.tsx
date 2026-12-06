"use client";

import type { ScenarioDto } from "@/lib/finance/schemas";
import { SCENARIO_COOKIE, SCENARIO_PARAM } from "@/lib/scenario";
import { useEffect } from "react";
import { ParamPicker } from "./param-picker";

/**
 * Scenario selector via `?scenario=<id>` (read on the server with `selectedScenario(param(params, SCENARIO_PARAM))`).
 * Remembers the shown scenario in a cookie as the last chosen one, used when the URL has none.
 */
export function ScenarioPicker({ scenarios, selected }: { scenarios: ScenarioDto[]; selected: ScenarioDto }) {
  useEffect(() => {
    document.cookie = `${SCENARIO_COOKIE}=${selected.id}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  }, [selected.id]);
  return (
    <ParamPicker
      param={SCENARIO_PARAM}
      label="Situatie"
      value={String(selected.id)}
      options={scenarios.map((scenario) => ({ value: String(scenario.id), label: scenario.name }))}
    />
  );
}
