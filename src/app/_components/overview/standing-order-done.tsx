"use client";

import { confirmStandingOrder, type ActionResult } from "@/app/actions";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { useState, useTransition } from "react";

/** Marks a transfer's standing order as changed at the bank. */
export function StandingOrderDone({ name }: { name: string }) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="space-y-1">
      <Button size="sm" disabled={pending} onClick={() => startTransition(async () => setResult(await confirmStandingOrder(name)))}>
        Aangepast bij de bank
      </Button>
      {result && !result.ok && <ResultMessage result={result} />}
    </div>
  );
}
