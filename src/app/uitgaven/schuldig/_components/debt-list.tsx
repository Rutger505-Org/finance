"use client";

import { deleteDebt, saveDebt, type ActionResult } from "@/app/actions";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { parseDay } from "@/lib/finance/dates";
import type { DebtDto } from "@/lib/finance/schemas";
import { date, moneyEuros } from "@/lib/format";
import { debtHref, spendingHref } from "@/lib/routes";
import Link from "next/link";
import { useState, useTransition } from "react";
import { DebtForm, type DebtLookups } from "./debt-form";
import { SettleForm, type SettleOption } from "./settle-form";

type Open = { id: number | "new"; form: "edit" | "settle" } | null;

/** Open debts with add, edit and settle, or the settled ones (`settled`) with a way to open them again. */
export function DebtList({
  title,
  description,
  debts,
  lookups,
  options = {},
  today,
  settled = false,
}: {
  title: string;
  description?: string;
  debts: DebtDto[];
  lookups: DebtLookups;
  /** Debt id → spendings that could have paid it back. */
  options?: Record<number, SettleOption[]>;
  today: string;
  settled?: boolean;
}) {
  const [open, setOpen] = useState<Open>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const close = () => setOpen(null);
  const name = <T extends { id: number; name: string }>(list: T[], id: number | null) => list.find((item) => item.id === id)?.name;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1">
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {!settled && (
          <Button size="sm" onClick={() => setOpen({ id: "new", form: "edit" })} disabled={open?.id === "new"}>
            Toevoegen
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {open?.id === "new" && <DebtForm lookups={lookups} today={today} onDone={close} />}
        <ResultMessage result={result} />
        {debts.length === 0 && open?.id !== "new" && <p className="text-muted-foreground text-sm">Niets, je staat quitte.</p>}
        <ul className="divide-y">
          {debts.map((debt) => (
            <li key={debt.id} className="group/row hover:bg-muted/50 -mx-2 rounded-md px-2 py-2 transition-colors">
              {open?.id === debt.id && open.form === "edit" ? (
                <DebtForm debt={debt} lookups={lookups} today={today} onDone={close} />
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 sm:flex">
                    <div className="min-w-0 sm:flex-1">
                      <Link href={debtHref(debt.id)} className="font-medium hover:underline">
                        {debt.description}
                      </Link>
                      <p className="text-muted-foreground text-sm">
                        {[
                          date(parseDay(debt.date)),
                          debt.creditor && `aan ${debt.creditor}`,
                          name(lookups.categories, debt.categoryId),
                          name(lookups.outings, debt.outingId),
                          name(lookups.pots, debt.potId) ?? "uit Over",
                          debt.note,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <p className="text-right font-medium tabular-nums">{moneyEuros(debt.amount)}</p>
                    <div className="col-span-2 flex justify-end gap-1">
                      {debt.spendingId === null ? (
                        <>
                          <Button size="sm" variant="outline" onClick={() => setOpen({ id: debt.id, form: "settle" })}>
                            Betaald
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setOpen({ id: debt.id, form: "edit" })}>
                            Bewerken
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={pending}
                            onClick={() => {
                              if (confirm(`"${debt.description}" verwijderen?`)) startTransition(async () => setResult(await deleteDebt(debt.id)));
                            }}
                          >
                            Verwijderen
                          </Button>
                        </>
                      ) : (
                        <>
                          <Link href={spendingHref(debt.spendingId)} className="self-center px-2 text-sm underline">
                            Betaling
                          </Link>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={pending}
                            onClick={() => startTransition(async () => setResult(await saveDebt(debt.id, { spendingId: null })))}
                          >
                            Toch niet betaald
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  {open?.id === debt.id && open.form === "settle" && (
                    <SettleForm debt={debt} options={options[debt.id] ?? []} today={today} onDone={close} />
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
