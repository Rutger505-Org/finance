import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { hintClass, Tooltip } from "@/components/ui/tooltip";
import { moneyEuros, potKindLabels } from "@/lib/format";
import type { PotKind } from "@/lib/finance/schemas";
import { cn } from "@/lib/utils";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export interface PotRow {
  id: number;
  name: string;
  kind: PotKind;
  color: string;
  href: string;
  planned: number;
  spent: number;
  /** Running: left this termijn; saving: the pot's balance. */
  left: number;
  status: { text: string; tone: "good" | "warn" | "muted"; tip: string } | null;
  spendings: { id: number; href: string; description: string; meta: string; amount: number }[];
}

const cols = "grid grid-cols-[minmax(11rem,2fr)_repeat(3,minmax(5rem,1fr))_minmax(8rem,1.4fr)] items-center gap-x-3";
const toneClass = { good: "text-green-400", warn: "text-amber-400", muted: "text-muted-foreground" } as const;

/** Per pot in the termijn: planned, spent, left, against the schedule; a row opens on its spendings. */
export function PotsCard({ pots, label, summary, footer }: { pots: PotRow[]; label: string; summary?: ReactNode; footer?: ReactNode }) {
  const total = (pick: (pot: PotRow) => number) => Math.round(pots.reduce((sum, pot) => sum + pick(pot) * 100, 0)) / 100;
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-2 space-y-0">
        <CardTitle className="text-base">Potjes {label}</CardTitle>
        {summary}
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="overflow-x-auto md:overflow-visible">
          <div role="table" className="min-w-[38rem] text-sm tabular-nums">
            <div role="row" className={cn(cols, "text-muted-foreground px-2 text-right font-medium")}>
              <span role="columnheader" className="py-2 pl-6 text-left">Potje</span>
              <span role="columnheader">Gepland</span>
              <span role="columnheader">Uitgegeven</span>
              <span role="columnheader">Over</span>
              <span role="columnheader" className="pl-4 text-left">Schema</span>
            </div>
            {pots.map((pot) => (
              <details key={pot.id} className="group border-t">
                <summary role="row" className={cn(cols, "hover:bg-muted/50 group-open:bg-muted/35 my-0.5 cursor-pointer list-none rounded-md px-2 text-right transition-colors [&::-webkit-details-marker]:hidden")}>
                  <span role="cell" className="flex min-w-0 items-center gap-2 py-2 text-left">
                    <ChevronRight className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
                    <span className="size-2 shrink-0 rounded-sm" style={{ background: pot.color }} />
                    <span className="truncate">{pot.name}</span>
                    <span className="bg-muted text-muted-foreground rounded-full px-2 text-xs">{potKindLabels[pot.kind].toLowerCase()}</span>
                  </span>
                  <span role="cell">{moneyEuros(pot.planned)}</span>
                  <span role="cell">{moneyEuros(pot.spent)}</span>
                  <span role="cell" className={cn("font-medium", pot.left < 0 && "text-red-400")}>
                    {pot.kind === "saving" ? `saldo ${moneyEuros(pot.left)}` : moneyEuros(pot.left)}
                  </span>
                  <span role="cell" className="pl-4 text-left">
                    {pot.status && (
                      <Tooltip content={pot.status.tip} align="end" className={toneClass[pot.status.tone]}>
                        <span className={hintClass}>{pot.status.text}</span>
                      </Tooltip>
                    )}
                  </span>
                </summary>
                <div className="mb-2.5 ml-8 border-l-2 pl-3" style={{ borderColor: pot.color }}>
                  {pot.spendings.length === 0 ? (
                    <p className="text-muted-foreground px-2 py-1">Geen uitgaven {label}.</p>
                  ) : (
                    <ul>
                      {pot.spendings.map((s) => (
                        <li key={s.id}>
                          <Link href={s.href} className="hover:bg-muted/50 flex justify-between gap-3 rounded-md px-2 py-1 transition-colors">
                            <span className="truncate">
                              {s.description} <span className="text-muted-foreground">{s.meta}</span>
                            </span>
                            <span>{moneyEuros(s.amount)}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="flex justify-end px-2 pt-1 text-xs">
                    <Link href={pot.href} className="underline">
                      Naar {pot.name} →
                    </Link>
                  </p>
                </div>
              </details>
            ))}
            <div role="row" className={cn(cols, "border-t px-2 py-2 text-right font-semibold")}>
              <span role="cell" className="pl-6 text-left">Samen</span>
              <span role="cell">{moneyEuros(total((p) => p.planned))}</span>
              <span role="cell">{moneyEuros(total((p) => p.spent))}</span>
              <span role="cell" />
              <span role="cell" />
            </div>
          </div>
        </div>
        {footer}
      </CardContent>
    </Card>
  );
}
