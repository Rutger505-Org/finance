"use client";

import { CashMarker } from "@/app/_components/cash-marker";
import { deleteSpending, type ActionResult } from "@/app/actions";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { parseDay } from "@/lib/finance/dates";
import type { SpendingDto } from "@/lib/finance/schemas";
import { date, moneyEuros } from "@/lib/format";
import { spendingHref } from "@/lib/routes";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { SpendingForm, type Lookups } from "./spending-form";

/**
 * "Alle uitgaven" card: spendings grouped per day (input newest first), add (like Posten), edit and delete.
 * `editId` opens that spending's editor (links from elsewhere, `?bewerk=`).
 */
export function SpendingList({
  spendings,
  lookups,
  today,
  editId,
  title = "Alle uitgaven",
  clearHref,
  potColors = {},
  missingPot = [],
  toolbar,
}: {
  spendings: SpendingDto[];
  lookups: Lookups;
  today: string;
  editId?: number;
  title?: string;
  /** Set when the list is filtered: link back to all. */
  clearHref?: string;
  /** Pot id → its color (`potColors`), for the pot badge. */
  potColors?: Record<number, string>;
  /** Spendings without a pot since `potsFrom` (`withoutPot`): an "uit Over" badge that opens the editor. */
  missingPot?: number[];
  /** Filters under the title. */
  toolbar?: ReactNode;
}) {
  const [editing, setEditing] = useState<number | "new" | null>(editId ?? null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const name = <T extends { id: number; name: string }>(list: T[], id: number | null) =>
    id === null ? undefined : (list.find((item) => item.id === id)?.name ?? `#${id}`);

  const days = new Map<string, SpendingDto[]>();
  for (const spending of spendings) days.set(spending.date, [...(days.get(spending.date) ?? []), spending]);

  function remove(spending: SpendingDto) {
    if (!confirm(`"${spending.description}" verwijderen?`)) return;
    startTransition(async () => setResult(await deleteSpending(spending.id)));
  }

  return (
    <Card>
      <CardHeader id="lijst" className="flex scroll-mt-4 flex-row items-center justify-between gap-4 space-y-0">
        <div className="min-w-0 space-y-1">
          <CardTitle>{title}</CardTitle>
          {clearHref && (
            <p className="text-muted-foreground text-sm tabular-nums">
              {spendings.length} {spendings.length === 1 ? "uitgave" : "uitgaven"},{" "}
              {moneyEuros(spendings.reduce((total, spending) => total + spending.amount, 0))} ·{" "}
              <Link href={clearHref} className="underline">
                Alle uitgaven
              </Link>
            </p>
          )}
        </div>
        <Button size="sm" onClick={() => setEditing("new")} disabled={editing === "new"}>
          Toevoegen
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {toolbar}
        {editing === "new" && (
          <div className="space-y-3">
            <p className="text-muted-foreground text-sm">
              Losse uitgaven van je lopende rekening. Categorie = waaraan, uitje = waarvoor. Een negatief bedrag is
              terugbetaald (Tikkie).
            </p>
            <SpendingForm lookups={lookups} today={today} onDone={() => setEditing(null)} />
          </div>
        )}
        <ResultMessage result={result} />
        {spendings.length === 0 && editing !== "new" && <p className="text-muted-foreground text-sm">Nog niets.</p>}
        {[...days].map(([day, items]) => (
          <section key={day}>
            <h3 className="text-muted-foreground flex justify-between border-b pb-1 text-sm font-medium tabular-nums">
              <span className="first-letter:uppercase">{date(parseDay(day))}</span>
              <span>{moneyEuros(items.reduce((total, item) => total + item.amount, 0))}</span>
            </h3>
            <ul className="divide-y">
              {items.map((spending) => (
                <li key={spending.id} id={`uitgave-${spending.id}`} className="group/row hover:bg-muted/50 -mx-2 scroll-mt-4 rounded-md px-2 py-2 transition-colors">
                  {editing === spending.id ? (
                    <SpendingForm
                      spending={spending}
                      lookups={lookups}
                      today={today}
                      onDone={() => setEditing(null)}
                    />
                  ) : (
                    <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 sm:flex">
                      <div className="min-w-0 sm:flex-1">
                        <p className="font-medium">
                          {spending.time && (
                            <span className="text-muted-foreground mr-2 font-normal tabular-nums">{spending.time}</span>
                          )}
                          <Link href={spendingHref(spending.id)} className="hover:underline">
                            {spending.description}
                          </Link>
                          {spending.potId !== null && (
                            <span className="bg-muted ml-2 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-normal" title="Uit dit potje">
                              <span className="size-1.5 rounded-sm" style={{ background: potColors[spending.potId] ?? "#a3a3a3" }} />
                              {name(lookups.pots, spending.potId) ?? "potje"}
                            </span>
                          )}
                          {spending.potId === null && missingPot.includes(spending.id) && (
                            <button
                              type="button"
                              onClick={() => setEditing(spending.id)}
                              className="bg-muted text-muted-foreground hover:text-foreground ml-2 rounded-full px-2 py-0.5 text-xs font-normal transition-colors"
                              title="Potje kiezen"
                            >
                              uit Over
                            </button>
                          )}
                          {spending.cash && <CashMarker className="ml-2" />}
                        </p>
                        <p className="text-muted-foreground text-sm">
                          {[
                            name(lookups.categories, spending.categoryId) ?? "Geen categorie",
                            name(lookups.outings, spending.outingId),
                            name(lookups.counterparties, spending.counterpartyId),
                            spending.note,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <p className={cn("text-right font-medium tabular-nums", spending.amount < 0 && "text-emerald-400")}>
                        {moneyEuros(spending.amount)}
                      </p>
                      <div className="col-span-2 flex justify-end gap-1 transition-opacity sm:opacity-0 sm:group-hover/row:opacity-100 sm:focus-within:opacity-100">
                        <Button size="sm" variant="outline" onClick={() => setEditing(spending.id)}>
                          Bewerken
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => remove(spending)} disabled={pending}>
                          Verwijderen
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </CardContent>
    </Card>
  );
}
