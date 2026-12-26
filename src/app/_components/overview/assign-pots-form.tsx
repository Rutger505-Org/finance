"use client";

import { saveSpending, type ActionResult } from "@/app/actions";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useState, useTransition } from "react";

export interface AssignRow {
  id: number;
  description: string;
  /** "wo 6 jan". */
  date: string;
  amount: string;
  /** Prefilled pot (`suggestPot`), null = none. */
  suggested: number | null;
}

/** Spendings without a pot, each with a pot select (prefilled when there's a suggestion); saves the chosen ones. */
export function AssignPotsForm({ rows, pots }: { rows: AssignRow[]; pots: { id: number; name: string }[] }) {
  const [chosen, setChosen] = useState<Record<number, string>>(
    Object.fromEntries(rows.map((row) => [row.id, row.suggested === null ? "" : String(row.suggested)])),
  );
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const picked = rows.filter((row) => chosen[row.id]);

  function save() {
    startTransition(async () => {
      for (const row of picked) {
        const outcome = await saveSpending(row.id, { potId: Number(chosen[row.id]) });
        if (!outcome.ok) return setResult(outcome);
      }
      setResult({ ok: true, message: `${picked.length} toegewezen` });
    });
  }

  return (
    <div className="space-y-2">
      <ul className="space-y-1.5">
        {rows.map((row) => (
          <li key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto_10rem] items-center gap-3">
            <span className="truncate">
              {row.description} <span className="text-muted-foreground">{row.date}</span>
            </span>
            <span className="text-right">{row.amount}</span>
            <Select
              aria-label={`Potje voor ${row.description}`}
              className="h-8"
              value={chosen[row.id]}
              onChange={(event) => setChosen({ ...chosen, [row.id]: event.target.value })}
            >
              <option value="">Kies potje</option>
              {pots.map((pot) => (
                <option key={pot.id} value={pot.id}>
                  {pot.name}
                </option>
              ))}
            </Select>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <span className="text-muted-foreground text-xs">Voorgevuld met het potje van de vorige uitgave bij dezelfde tegenrekening.</span>
        <Button size="sm" onClick={save} disabled={pending || picked.length === 0}>
          Toewijzen{picked.length > 0 && picked.length < rows.length ? ` (${picked.length})` : ""}
        </Button>
      </div>
      <ResultMessage result={result} />
    </div>
  );
}
