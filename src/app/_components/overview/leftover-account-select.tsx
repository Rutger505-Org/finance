"use client";

import { saveLeftoverAccount, type ActionResult } from "@/app/actions";
import { ResultMessage } from "@/components/issues";
import { Select } from "@/components/ui/select";
import { useId, useState, useTransition } from "react";

/** Settings `leftoverAccountId`: the savings account "Over" goes to; saved on change. */
export function LeftoverAccountSelect({ accounts, selected }: { accounts: { id: number; name: string }[]; selected: number | null }) {
  const id = useId();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="text-muted-foreground shrink-0 text-sm">
          Gaat naar
        </label>
        <Select
          id={id}
          className="h-8 w-auto"
          disabled={pending}
          defaultValue={selected === null ? "" : String(selected)}
          onChange={(event) => {
            const value = event.target.value;
            startTransition(async () => setResult(await saveLeftoverAccount(value ? Number(value) : null)));
          }}
        >
          <option value="">Kies spaarrekening</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </Select>
      </div>
      {result && !result.ok && <ResultMessage result={result} />}
    </div>
  );
}
