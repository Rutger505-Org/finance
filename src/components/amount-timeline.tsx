"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AmountRow } from "@/lib/amount-timeline";
import { useId } from "react";

/** Edits an amount timeline: an amount from the beginning plus changes from a date. Parse with `parseAmountRows`. */
export function AmountTimeline({
  value,
  onChange,
  today,
  label,
  hint,
}: {
  value: AmountRow[];
  onChange: (rows: AmountRow[]) => void;
  /** ISO date a new change starts on. */
  today: string;
  label: string;
  hint?: string;
}) {
  const id = useId();
  const update = (index: number, patch: Partial<AmountRow>) =>
    onChange(value.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-medium">{label}</legend>
      {value.map((row, index) => (
        <div key={index} className="flex flex-wrap items-end gap-2">
          {index === 0 ? (
            <p className="text-muted-foreground h-9 w-40 text-sm leading-9">Vanaf begin</p>
          ) : (
            <div className="w-40 space-y-1">
              <Label htmlFor={`${id}-from-${index}`} className="sr-only">
                Vanaf datum
              </Label>
              <Input
                id={`${id}-from-${index}`}
                type="date"
                value={row.from}
                onChange={(event) => update(index, { from: event.target.value })}
                required
              />
            </div>
          )}
          <div className="w-32 space-y-1">
            <Label htmlFor={`${id}-amount-${index}`} className="sr-only">
              {label}
            </Label>
            <Input
              id={`${id}-amount-${index}`}
              inputMode="decimal"
              value={row.amount}
              onChange={(event) => update(index, { amount: event.target.value })}
              placeholder="0,00"
              required
            />
          </div>
          {index > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Wijziging ${index} verwijderen`}
              onClick={() => onChange(value.filter((_, i) => i !== index))}
              className="h-9"
            >
              ✕
            </Button>
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...value, { from: today, amount: "" }])}
        >
          Wijzig vanaf datum
        </Button>
        {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
      </div>
    </fieldset>
  );
}
