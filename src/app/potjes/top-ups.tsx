"use client";

import { deletePotTopUp, savePotTopUp, type ActionResult } from "@/app/actions";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseDay } from "@/lib/finance/dates";
import type { PotTopUpDto } from "@/lib/finance/schemas";
import { amountText, date as shortDate, moneyEuros, parseAmount } from "@/lib/format";
import { useId, useState, useTransition } from "react";

const SHOWN = 5;

/** "Bijstorten" of a saving pot: money from the current to the buffer account outside the plan, newest first. */
export function PotTopUps({
  potId,
  topUps,
  today,
}: {
  potId: number;
  topUps: PotTopUpDto[];
  today: string;
}) {
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function remove(topUp: PotTopUpDto) {
    if (!confirm(`Bijstorting "${topUp.description}" verwijderen?`)) return;
    startTransition(async () => setResult(await deletePotTopUp(topUp.id)));
  }

  return (
    <div className="space-y-2 border-t pt-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">Bijgestort</p>
        {editing !== "new" && (
          <Button size="sm" variant="outline" onClick={() => setEditing("new")}>
            Bijstorten
          </Button>
        )}
      </div>
      {editing === "new" && <TopUpForm potId={potId} today={today} onDone={() => setEditing(null)} />}
      <ResultMessage result={result} />
      {topUps.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nog niet. Bijstorten = geld van de lopende rekening naar de buffer voor dit potje, buiten de inleg om.
        </p>
      ) : (
        <ul className="space-y-1 text-sm tabular-nums">
          {(all ? topUps : topUps.slice(0, SHOWN)).map((topUp) =>
            editing === topUp.id ? (
              <li key={topUp.id}>
                <TopUpForm potId={potId} topUp={topUp} today={today} onDone={() => setEditing(null)} />
              </li>
            ) : (
              <li key={topUp.id} className="flex items-center gap-2">
                <span className="text-muted-foreground w-24 shrink-0">
                  {shortDate(parseDay(topUp.date))} {topUp.date.slice(0, 4)}
                </span>
                <span className="min-w-0 flex-1 truncate" title={topUp.note ?? undefined}>
                  {topUp.description}
                </span>
                <span>{moneyEuros(topUp.amount)}</span>
                <Button size="sm" variant="ghost" onClick={() => setEditing(topUp.id)}>
                  Bewerken
                </Button>
                <Button size="sm" variant="ghost" onClick={() => remove(topUp)} disabled={pending}>
                  Weg
                </Button>
              </li>
            ),
          )}
        </ul>
      )}
      {!all && topUps.length > SHOWN && (
        <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
          Alle {topUps.length} tonen
        </Button>
      )}
    </div>
  );
}

function TopUpForm({
  potId,
  topUp,
  today,
  onDone,
}: {
  potId: number;
  topUp?: PotTopUpDto;
  today: string;
  onDone: () => void;
}) {
  const id = useId();
  const [amount, setAmount] = useState(topUp ? amountText(topUp.amount) : "");
  const [date, setDate] = useState(topUp?.date ?? today);
  const [time, setTime] = useState(topUp?.time ?? "");
  const [description, setDescription] = useState(topUp?.description ?? "Bijstorting");
  const [note, setNote] = useState(topUp?.note ?? "");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = parseAmount(amount);
    if (value === null || value <= 0) {
      setResult({ ok: false, error: "Vul een bedrag groter dan 0 in" });
      return;
    }
    startTransition(async () => {
      const response = await savePotTopUp(topUp?.id ?? null, {
        potId,
        date,
        time: time || null,
        amount: value,
        description,
        note: note.trim() || null,
      });
      setResult(response);
      if (response.ok) onDone();
    });
  }

  return (
    <form onSubmit={submit} className="bg-muted/30 space-y-3 rounded-md border p-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor={`${id}-amount`}>Bedrag (€)</Label>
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
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor={`${id}-description`}>Omschrijving</Label>
          <Input
            id={`${id}-description`}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            required
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-note`}>Notitie</Label>
          <Input id={`${id}-note`} value={note} onChange={(event) => setNote(event.target.value)} />
        </div>
      </div>
      <ResultMessage result={result} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          Opslaan
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Annuleren
        </Button>
      </div>
    </form>
  );
}
