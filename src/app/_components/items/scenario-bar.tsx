"use client";

import { deleteScenario, saveScenario, type ActionResult } from "@/app/actions";
import { ScenarioPicker } from "@/components/pickers";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseDay } from "@/lib/finance/dates";
import type { ScenarioDto } from "@/lib/finance/schemas";
import { SCENARIO_PARAM } from "@/lib/scenario";
import { dateLong } from "@/lib/format";
import { withParams } from "@/lib/url";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";

/** Switch between scenarios (ScenarioPicker, `?scenario=`) and add, edit (name, start date) or delete them. */
export function ScenarioBar({ scenarios, selected }: { scenarios: ScenarioDto[]; selected: ScenarioDto }) {
  const [mode, setMode] = useState<"new" | "edit" | null>(null);
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();

  const act = (fn: () => Promise<ActionResult | void>) =>
    startTransition(async () => {
      const response = await fn();
      setResult(response ?? null);
      if (!response || response.ok) setMode(null);
    });

  function open(next: "new" | "edit") {
    setMode(mode === next ? null : next);
    setName(next === "edit" ? selected.name : "");
    setStartDate(next === "edit" ? (selected.startDate ?? "") : "");
    setResult(null);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    act(async () => {
      const input = { name, startDate: startDate || null };
      if (mode === "edit") return saveScenario(selected.id, input);
      const response = await saveScenario(null, input);
      if (response.ok && response.id) router.push(withParams(pathname, search.toString(), { [SCENARIO_PARAM]: String(response.id) }));
      return response;
    });
  }

  function remove() {
    if (!confirm(`Situatie "${selected.name}" verwijderen? Posten die alleen hierin zitten gaan mee.`)) return;
    act(async () => {
      const response = await deleteScenario(selected.id);
      if (response.ok) router.push(withParams(pathname, search.toString(), { [SCENARIO_PARAM]: null }));
      return response;
    });
  }

  function makeReal() {
    if (!confirm(`"${selected.name}" de echte situatie maken? Het overzicht en de overboekingen rekenen dan hiermee.`)) {
      return;
    }
    act(() => saveScenario(selected.id, { real: true }));
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <ScenarioPicker scenarios={scenarios} selected={selected} />
        <Button size="sm" variant="ghost" onClick={() => open("new")} aria-label="Situatie toevoegen">
          + Situatie
        </Button>
        <Button size="sm" variant="ghost" onClick={() => open("edit")}>
          Bewerken
        </Button>
        {!selected.real && (
          <>
            <Button size="sm" variant="ghost" onClick={makeReal} disabled={pending}>
              Maak echt
            </Button>
            <Button size="sm" variant="ghost" onClick={remove} disabled={pending}>
              Verwijderen
            </Button>
          </>
        )}
      </div>
      {mode && (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="scenario-name">Naam</Label>
            <Input
              id="scenario-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Naam van de situatie"
              className="w-56"
              required
              autoFocus
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="scenario-start">Startdatum</Label>
            <Input
              id="scenario-start"
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              className="w-44"
              aria-describedby="scenario-start-help"
            />
          </div>
          <Button type="submit" size="sm" disabled={pending}>
            {mode === "new" ? "Toevoegen" : "Opslaan"}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setMode(null)}>
            Annuleren
          </Button>
          <p id="scenario-start-help" className="text-muted-foreground w-full text-xs">
            Startdatum: vanaf wanneer dit scenario geldt; leeg = nu. Spaargeld wordt vanaf dan verdeeld.
          </p>
        </form>
      )}
      <ResultMessage result={result} />
      {selected.startDate && (
        <p className="text-muted-foreground text-sm">Geldt vanaf {dateLong(parseDay(selected.startDate))}.</p>
      )}
      {!selected.real && (
        <p className="text-muted-foreground text-sm">
          Vergelijking: het overzicht en de overboekingen rekenen met de echte situatie.
        </p>
      )}
    </div>
  );
}
