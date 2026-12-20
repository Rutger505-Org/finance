"use client";

import { CashMarker } from "@/app/_components/cash-marker";
import { addCashMovement, deleteCashMovement, type ActionResult } from "@/app/actions";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { CashEntry, CashMovementKind } from "@/lib/finance/cash";
import { parseDay } from "@/lib/finance/dates";
import { date as shortDate, moneyEuros, parseAmount } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useId, useState, useTransition } from "react";

const SHOWN = 20;

const movementLabels: Record<CashMovementKind, (amount: number) => string> = {
  set: (amount) => `correctie naar ${moneyEuros(amount)}`,
  withdrawal: () => "opname",
  deposit: () => "naar rekening",
};

const placeholders: Partial<Record<CashMovementKind, string>> = { withdrawal: "Pinautomaat", deposit: "Contant terug" };

/** Every movement and cash spending, newest first, with the balance after it; movements can be deleted. */
export function CashEntries({ entries }: { entries: CashEntry[] }) {
  const [all, setAll] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const newest = [...entries].reverse();

  function remove(entry: CashEntry) {
    if (!confirm(`"${entry.description}" verwijderen?`)) return;
    startTransition(async () => setResult(await deleteCashMovement(entry.id)));
  }

  if (entries.length === 0) return <p className="text-muted-foreground text-sm">Nog niets.</p>;
  return (
    <div className="space-y-2">
      <ResultMessage result={result} />
      <ul className="space-y-1 text-sm tabular-nums">
        {(all ? newest : newest.slice(0, SHOWN)).map((entry) => (
          <li key={`${entry.type}-${entry.id}`} className="flex items-center gap-2">
            <span className="text-muted-foreground w-28 shrink-0">
              {shortDate(parseDay(entry.date))} {entry.date.slice(0, 4)}
              {entry.time && ` ${entry.time}`}
            </span>
            <span className="min-w-0 flex-1 truncate">
              {entry.description}
              {entry.type === "spending" ? (
                <CashMarker className="ml-2" />
              ) : (
                <span className="text-muted-foreground ml-2 text-xs">
                  {movementLabels[entry.kind](entry.amount)}
                </span>
              )}
            </span>
            <span className={cn("w-24 text-right", entry.change > 0 && "text-emerald-700")}>
              {entry.change > 0 ? "+" : ""}
              {moneyEuros(entry.change)}
            </span>
            <span className={cn("text-muted-foreground w-24 text-right", entry.balance < 0 && "text-red-700")}>
              {moneyEuros(entry.balance)}
            </span>
            {entry.type === "movement" ? (
              <Button size="sm" variant="ghost" onClick={() => remove(entry)} disabled={pending}>
                Weg
              </Button>
            ) : (
              <span className="w-12" />
            )}
          </li>
        ))}
      </ul>
      {!all && entries.length > SHOWN && (
        <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
          Alle {entries.length} tonen
        </Button>
      )}
    </div>
  );
}

/**
 * `set`: the counted cash amount (>= 0) at that moment. `withdrawal`: money from the current account into cash.
 * `deposit`: cash put back on the current account.
 */
export function CashMovementForm({ kind, today }: { kind: CashMovementKind; today: string }) {
  const id = useId();
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("");
  const [description, setDescription] = useState(kind === "set" ? "Geteld" : "");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = parseAmount(amount);
    if (value === null || value < 0 || (kind !== "set" && value === 0)) {
      setResult({ ok: false, error: kind === "set" ? "Vul een bedrag van 0 of meer in" : "Vul een bedrag groter dan 0 in" });
      return;
    }
    startTransition(async () => {
      const response = await addCashMovement({ kind, date, time: time || null, amount: value, description });
      setResult(response);
      if (response.ok) {
        setAmount("");
        setTime("");
        if (kind !== "set") setDescription("");
      }
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor={`${id}-amount`}>{kind === "set" ? "Nieuw bedrag (€)" : "Bedrag (€)"}</Label>
          <Input
            id={`${id}-amount`}
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0,00"
            required
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-date`}>Datum</Label>
          <Input
            id={`${id}-date`}
            type="date"
            max={today}
            value={date}
            onChange={(event) => setDate(event.target.value)}
            required
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-time`}>Tijd (optioneel)</Label>
          <Input id={`${id}-time`} type="time" value={time} onChange={(event) => setTime(event.target.value)} />
        </div>
        <div className="space-y-1 sm:col-span-3">
          <Label htmlFor={`${id}-description`}>Omschrijving</Label>
          <Input
            id={`${id}-description`}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={placeholders[kind]}
            required
          />
        </div>
      </div>
      <ResultMessage result={result} />
      <Button type="submit" size="sm" disabled={pending}>
        {kind === "set" ? "Corrigeren" : "Toevoegen"}
      </Button>
    </form>
  );
}
