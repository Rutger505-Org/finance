"use client";

import { savePotsFrom, type ActionResult } from "@/app/actions";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useId, useState, useTransition } from "react";

/** Settings `potsFrom`: from this date pot-less spendings are listed under Zonder potje; empty = no Zonder potje list. */
export function PotsFromForm({ potsFrom }: { potsFrom: string | null }) {
  const id = useId();
  const [value, setValue] = useState(potsFrom ?? "");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => setResult(await savePotsFrom(value || null)));
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor={`${id}-from`}>Uitgaven zonder potje tonen vanaf</Label>
          <Input id={`${id}-from`} type="date" value={value} onChange={(event) => setValue(event.target.value)} />
        </div>
        <Button type="submit" size="sm" variant="outline" disabled={pending || value === (potsFrom ?? "")}>
          Opslaan
        </Button>
      </div>
      <ResultMessage result={result} />
    </form>
  );
}
