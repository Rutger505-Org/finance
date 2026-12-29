"use client";

import { saveDebt, saveSpending, type ActionResult } from "@/app/actions";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { DebtDto } from "@/lib/finance/schemas";
import { useId, useState, useTransition } from "react";

const CASH = "cash";

export interface SettleOption {
  id: number;
  label: string;
}

/**
 * Paid back: with an already booked spending, or in cash (makes that spending). A tikkie still to be booked isn't
 * settled here, booking its bank line does that.
 */
export function SettleForm({ debt, options, today, onDone }: { debt: DebtDto; options: SettleOption[]; today: string; onDone: () => void }) {
  const id = useId();
  const [value, setValue] = useState("");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const response =
        value === CASH
          ? await saveSpending(null, {
              date: today,
              amount: debt.amount,
              description: debt.description,
              categoryId: debt.categoryId,
              outingId: debt.outingId,
              potId: debt.potId,
              note: debt.note,
              cash: true,
              debtIds: [debt.id],
            })
          : await saveDebt(debt.id, { spendingId: Number(value) });
      setResult(response);
      if (response.ok) onDone();
    });
  }

  return (
    <form onSubmit={submit} className="bg-muted/30 space-y-3 rounded-md border p-4">
      <p className="text-muted-foreground text-sm">
        Tikkie betaald maar nog niet geboekt? Dan hoef je niets te doen: bij het boeken van de bankregel gaat deze vanzelf weg.
      </p>
      <div className="space-y-1">
        <Label htmlFor={id}>Betaald met</Label>
        <Select id={id} value={value} onChange={(event) => setValue(event.target.value)} required>
          <option value="">Kies…</option>
          <option value={CASH}>Contant, vandaag</option>
          {options.length > 0 && (
            <optgroup label="Geboekte uitgave">
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </optgroup>
          )}
        </Select>
      </div>
      <ResultMessage result={result} />
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          Afvinken
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Annuleren
        </Button>
      </div>
    </form>
  );
}
