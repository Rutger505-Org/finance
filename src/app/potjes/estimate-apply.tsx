"use client";

import { savePot, type ActionResult } from "@/app/actions";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { useState, useTransition } from "react";

/** Applies a suggested amount as a new amount timeline entry from `from` (the next termijn): earlier numbers stay. */
export function EstimateApply({ potId, amount, from, label }: { potId: number; amount: number; from: string; label: string }) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="space-y-1">
      <Button
        size="sm"
        variant="outline"
        disabled={pending || result?.ok === true}
        onClick={() => startTransition(async () => setResult(await savePot(potId, { amountPerTerm: amount, amountFrom: from })))}
      >
        {label}
      </Button>
      <ResultMessage result={result} />
    </div>
  );
}
