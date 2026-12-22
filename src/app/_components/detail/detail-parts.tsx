import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { AmountEntry } from "@/lib/finance/amounts";
import { parseDay, type Day } from "@/lib/finance/dates";
import { bookedLineDescription, type Occurrence } from "@/lib/finance/occurrences";
import type { BookedLineDto } from "@/lib/finance/schemas";
import { dateYear, moneyEuros, relativeDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import Link from "next/link";
import type { ReactNode } from "react";

/** Back link above a detail page. */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="text-sm underline">
      ← {label}
    </Link>
  );
}

/** Small colored label next to a title. */
export function Badge({ children, tone = "sky" }: { children: ReactNode; tone?: "sky" | "emerald" | "amber" }) {
  const tones = {
    sky: "bg-sky-500/15 text-sky-400",
    emerald: "bg-emerald-500/15 text-emerald-400",
    amber: "bg-amber-500/15 text-amber-400",
  };
  return <span className={cn("ml-2 rounded px-1.5 py-0.5 text-xs font-normal", tones[tone])}>{children}</span>;
}

export interface Fact {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}

/** Label/value rows. */
export function FactList({ facts }: { facts: Fact[] }) {
  return (
    <dl className="divide-y text-sm tabular-nums">
      {facts.map((fact) => (
        <div key={fact.label} className="flex items-start justify-between gap-4 py-1.5">
          <dt className="text-muted-foreground">{fact.label}</dt>
          <dd className="text-right">
            {fact.value}
            {fact.hint && <span className="text-muted-foreground block text-xs">{fact.hint}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** An amount timeline: from the beginning, then each change; the one valid today marked. `format` per unit. */
export function AmountTimelineCard({
  amounts,
  today,
  format,
  description,
}: {
  amounts: AmountEntry[];
  today: Day;
  format: (amount: number) => string;
  description?: string;
}) {
  const current = amounts.findLastIndex((entry) => entry.from === null || entry.from <= today);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bedrag door de tijd</CardTitle>
        <CardDescription>
          {description ?? "Een nieuw bedrag geldt vanaf zijn datum; eerdere keren houden hun bedrag."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y text-sm tabular-nums">
          {amounts.map((entry, index) => (
            <li
              key={entry.from ?? "begin"}
              className={cn("flex justify-between gap-4 py-1.5", index === current && "font-medium")}
            >
              <span>
                {entry.from === null ? "Vanaf het begin" : `Vanaf ${dateYear(entry.from)}`}
                {index === current && <span className="text-muted-foreground ml-1 text-xs">(nu)</span>}
              </span>
              <span>{format(entry.amount)}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/** The next occurrences with their amount. */
export function UpcomingCard({
  occurrences,
  today,
  format,
  title = "Komende keren",
}: {
  occurrences: Occurrence[];
  today: Day;
  format: (amount: number) => string;
  title?: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {occurrences.length === 0 ? (
          <p className="text-muted-foreground text-sm">Geen meer: gestopt.</p>
        ) : (
          <ul className="divide-y text-sm tabular-nums">
            {occurrences.map((occurrence) => (
              <li key={occurrence.day} className="flex justify-between gap-4 py-1.5">
                <span className="first-letter:uppercase">
                  {occurrence.day > today + 1 ? dateYear(occurrence.day) : relativeDate(occurrence.day, today)}
                </span>
                <span>{format(occurrence.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

const planLabels = { income: "inkomen", expense: "betaling", refund: "terug naar lopend", transfer: "overboeking" } as const;

/** Bank lines booked on this item: date, bank description, amount (bank sign) and the occurrence they belong to. */
export function BookedLinesCard({ lines, empty = "Nog geen geboekte regels." }: { lines: BookedLineDto[]; empty?: string }) {
  const newestFirst = [...lines].reverse();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Geboekte regels{lines.length > 0 && `: ${lines.length}`}</CardTitle>
        <CardDescription>Regels van het bankafschrift die hierop geboekt zijn, nieuwste eerst.</CardDescription>
      </CardHeader>
      <CardContent>
        {lines.length === 0 ? (
          <p className="text-muted-foreground text-sm">{empty}</p>
        ) : (
          <ul className="divide-y text-sm tabular-nums">
            {newestFirst.map((line) => (
              <li key={line.key} className="flex items-start justify-between gap-4 py-1.5">
                <span className="min-w-0">
                  <span className="block truncate">{bookedLineDescription(line.key)}</span>
                  <span className="text-muted-foreground text-xs">
                    {dateYear(parseDay(line.date))}
                    {line.plan && line.plan.kind !== "fixed" && (
                      <>
                        {" "}
                        · {planLabels[line.plan.kind]} van {dateYear(parseDay(line.plan.date))}
                      </>
                    )}
                  </span>
                </span>
                <span className={cn("shrink-0", line.amount > 0 && "text-green-400")}>{moneyEuros(line.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
