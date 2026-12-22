"use client";

import { assignPot, type ActionResult } from "@/app/actions";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { PotAssignResult } from "@/lib/finance/schemas";
import { parseDay } from "@/lib/finance/dates";
import { dateYear, moneyEuros } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useId, useState, useTransition } from "react";

const SHOWN = 15;

interface Option {
  id: number;
  name: string;
}

/**
 * Bulk assign old spendings without a pot to a pot, by category, outing and/or payment period: first a preview of what
 * matches, then assign. Changing a filter drops the preview, so what is assigned is always what was shown.
 */
export function AssignPotForm({
  pots,
  categories,
  outings,
}: {
  pots: Option[];
  categories: Option[];
  outings: (Option & { date: string | null })[];
}) {
  const id = useId();
  const [filter, setFilter] = useState({ potId: "", categoryId: "", outingId: "", from: "", to: "" });
  const [preview, setPreview] = useState<PotAssignResult | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  const change = (key: keyof typeof filter) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFilter({ ...filter, [key]: event.target.value });
    setPreview(null);
    setResult(null);
  };
  const input = (apply: boolean) => ({
    potId: Number(filter.potId),
    ...(filter.categoryId && { categoryId: Number(filter.categoryId) }),
    ...(filter.outingId && { outingId: Number(filter.outingId) }),
    ...(filter.from && { from: filter.from }),
    ...(filter.to && { to: filter.to }),
    apply,
  });
  const send = (apply: boolean) =>
    startTransition(async () => {
      const response = await assignPot(input(apply));
      setResult(response);
      setPreview(response.ok && response.assigned && !apply ? response.assigned : null);
    });
  const potName = pots.find((pot) => String(pot.id) === filter.potId)?.name;
  const hasFilter = Boolean(filter.categoryId || filter.outingId || filter.from || filter.to);

  return (
    <div className="space-y-4">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          send(false);
        }}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
      >
        <div className="space-y-1">
          <Label htmlFor={`${id}-pot`}>Naar potje</Label>
          <Select id={`${id}-pot`} value={filter.potId} onChange={change("potId")} required>
            <option value="">Kies…</option>
            {pots.map((pot) => (
              <option key={pot.id} value={pot.id}>
                {pot.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-category`}>Categorie</Label>
          <Select id={`${id}-category`} value={filter.categoryId} onChange={change("categoryId")}>
            <option value="">Alle</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-outing`}>Uitje</Label>
          <Select id={`${id}-outing`} value={filter.outingId} onChange={change("outingId")}>
            <option value="">Alle</option>
            {outings.map((outing) => (
              <option key={outing.id} value={outing.id}>
                {outing.name}
                {outing.date && ` (${outing.date})`}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-from`}>Betaald vanaf</Label>
          <Input id={`${id}-from`} type="date" value={filter.from} onChange={change("from")} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-to`}>Betaald t/m</Label>
          <Input id={`${id}-to`} type="date" value={filter.to} onChange={change("to")} />
        </div>
        <div className="sm:col-span-2 lg:col-span-5">
          <Button type="submit" size="sm" variant="outline" disabled={pending || !filter.potId || !hasFilter}>
            Bekijken
          </Button>
        </div>
      </form>

      {preview && (
        <div className="space-y-2 text-sm">
          <p className="font-medium">
            {preview.count === 0
              ? "Geen uitgaven zonder potje die hierbij passen."
              : `${preview.count} ${preview.count === 1 ? "uitgave" : "uitgaven"} zonder potje, samen ${moneyEuros(preview.total)}`}
          </p>
          {preview.count > 0 && (
            <>
              <ul className="divide-y tabular-nums">
                {preview.spendings.slice(0, SHOWN).map((spending) => (
                  <li key={spending.id} className="flex items-center gap-3 py-1">
                    <span className="text-muted-foreground w-24 shrink-0">{dateYear(parseDay(spending.date))}</span>
                    <span className="min-w-0 flex-1 truncate">{spending.description}</span>
                    <span className={cn(spending.amount < 0 && "text-green-700")}>{moneyEuros(spending.amount)}</span>
                  </li>
                ))}
              </ul>
              {preview.count > SHOWN && <p className="text-muted-foreground">en nog {preview.count - SHOWN}.</p>}
              <Button size="sm" disabled={pending} onClick={() => send(true)}>
                {preview.count} toewijzen aan {potName}
              </Button>
            </>
          )}
        </div>
      )}
      <ResultMessage result={result} />
    </div>
  );
}
