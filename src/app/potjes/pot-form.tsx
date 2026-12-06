"use client";

import { savePot, type ActionResult } from "@/app/actions";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PotDto, ScenarioDto } from "@/lib/finance/schemas";
import { amountText, parseAmount } from "@/lib/format";
import { useId, useState, useTransition } from "react";

/** Create or edit a pot. */
export function PotForm({
  pot,
  scenarios,
  today,
  onDone,
}: {
  pot?: PotDto;
  scenarios: ScenarioDto[];
  today: string;
  onDone: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(pot?.name ?? "");
  const [amount, setAmount] = useState(pot ? amountText(pot.amountPerTerm) : "");
  const [from, setFrom] = useState(pot?.from ?? today);
  const [until, setUntil] = useState(pot?.until ?? "");
  const [active, setActive] = useState(pot?.active ?? true);
  const [inScenarios, setInScenarios] = useState<number[]>(
    () => pot?.scenarioIds ?? scenarios.map((s) => s.id),
  );
  const [note, setNote] = useState(pot?.note ?? "");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = parseAmount(amount);
    if (value === null || value < 0) {
      setResult({ ok: false, error: "Vul een geldig bedrag in, bijv. 25,00" });
      return;
    }
    if (inScenarios.length === 0) {
      setResult({ ok: false, error: "Kies minstens één situatie" });
      return;
    }
    const scenarioIds = scenarios.every((s) => inScenarios.includes(s.id))
      ? null
      : inScenarios;
    startTransition(async () => {
      const response = await savePot(pot?.id ?? null, {
        name,
        amountPerTerm: value,
        from,
        until: until || null,
        active,
        scenarioIds,
        note: note.trim() || null,
      });
      setResult(response);
      if (response.ok) onDone();
    });
  }

  return (
    <form
      onSubmit={submit}
      className="bg-muted/30 space-y-3 rounded-md border p-4"
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor={`${id}-name`}>Naam</Label>
          <Input
            id={`${id}-name`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-amount`}>Per termijn (€)</Label>
          <Input
            id={`${id}-amount`}
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0,00"
            required
          />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor={`${id}-from`}>Vanaf</Label>
          <Input
            id={`${id}-from`}
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            required
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-until`}>Tot en met (optioneel)</Label>
          <Input
            id={`${id}-until`}
            type="date"
            value={until}
            onChange={(event) => setUntil(event.target.value)}
          />
        </div>
        <p className="text-muted-foreground self-end text-xs sm:pb-2">
          Elke termijn vanaf deze dag krijgt het potje het bedrag; daarna
          houdt het zijn saldo.
        </p>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${id}-note`}>Notitie</Label>
        <Input
          id={`${id}-note`}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      {scenarios.length > 1 && (
        <fieldset className="flex flex-wrap gap-4 text-sm">
          <legend className="mb-1 text-sm font-medium">Geldt in</legend>
          {scenarios.map((scenario) => (
            <label key={scenario.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={inScenarios.includes(scenario.id)}
                onChange={(event) =>
                  setInScenarios((ids) =>
                    event.target.checked
                      ? [...ids, scenario.id]
                      : ids.filter((value) => value !== scenario.id),
                  )
                }
              />
              {scenario.name}
            </label>
          ))}
        </fieldset>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={active}
          onChange={(event) => setActive(event.target.checked)}
        />
        Actief (inactief = gepauzeerd, krijgt niets)
      </label>
      <ResultMessage result={result} />
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pot ? "Opslaan" : "Toevoegen"}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Annuleren
        </Button>
      </div>
    </form>
  );
}
