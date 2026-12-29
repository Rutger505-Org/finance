"use client";

import { saveDebt, type ActionResult } from "@/app/actions";
import {
  CategoryField,
  idOrNull,
  NewOutingFields,
  OutingField,
  PotField,
  text,
  useOutingChoice,
} from "@/app/uitgaven/_components/spending-fields";
import type { Lookups } from "@/app/uitgaven/_components/spending-form";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DebtDto } from "@/lib/finance/schemas";
import { amountText, parseAmount } from "@/lib/format";
import { useId, useState, useTransition } from "react";

export type DebtLookups = Omit<Lookups, "counterparties">;

export function DebtForm({ debt, lookups, today, onDone }: { debt?: DebtDto; lookups: DebtLookups; today: string; onDone: () => void }) {
  const id = useId();
  const [date, setDate] = useState(debt?.date ?? today);
  const [amount, setAmount] = useState(debt ? amountText(debt.amount) : "");
  const [description, setDescription] = useState(debt?.description ?? "");
  const [creditor, setCreditor] = useState(debt?.creditor ?? "");
  const [categoryId, setCategoryId] = useState(text(debt?.categoryId));
  const [potId, setPotId] = useState(text(debt?.potId));
  const [note, setNote] = useState(debt?.note ?? "");
  const outing = useOutingChoice(debt?.outingId, debt?.date ?? today);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = parseAmount(amount);
    if (value === null || value <= 0) {
      setResult({ ok: false, error: "Vul een bedrag groter dan 0 in, bijv. 6,50" });
      return;
    }
    startTransition(async () => {
      const chosen = await outing.resolve();
      if (!chosen.ok) {
        setResult(chosen);
        return;
      }
      const response = await saveDebt(debt?.id ?? null, {
        date,
        amount: value,
        description,
        creditor: creditor.trim() || null,
        categoryId: idOrNull(categoryId),
        outingId: chosen.outingId,
        potId: idOrNull(potId),
        note: note.trim() || null,
      });
      setResult(response);
      if (response.ok) onDone();
    });
  }

  return (
    <form onSubmit={submit} className="bg-muted/30 space-y-3 rounded-md border p-4">
      <div className="grid gap-3 sm:grid-cols-[10rem_8rem_1fr_10rem]">
        <div className="space-y-1">
          <Label htmlFor={`${id}-date`}>Datum</Label>
          <Input id={`${id}-date`} type="date" max={today} value={date} onChange={(event) => setDate(event.target.value)} required />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-amount`}>Bedrag (€)</Label>
          <Input id={`${id}-amount`} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0,00" required />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-description`}>Omschrijving</Label>
          <Input id={`${id}-description`} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="2 bier" required />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-creditor`}>Aan wie</Label>
          <Input id={`${id}-creditor`} value={creditor} onChange={(event) => setCreditor(event.target.value)} />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <CategoryField categories={lookups.categories} value={categoryId} onChange={setCategoryId} />
        <OutingField outings={lookups.outings} choice={outing} />
        <PotField pots={lookups.pots} value={potId} onChange={setPotId} />
      </div>
      <NewOutingFields choice={outing} />
      <div className="space-y-1">
        <Label htmlFor={`${id}-note`}>Notitie</Label>
        <Input id={`${id}-note`} value={note} onChange={(event) => setNote(event.target.value)} />
      </div>
      <ResultMessage result={result} />
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {debt ? "Opslaan" : "Toevoegen"}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Annuleren
        </Button>
      </div>
    </form>
  );
}
