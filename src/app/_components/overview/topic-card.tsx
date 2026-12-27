import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export interface TopicRow {
  key: string;
  label: string;
  href: string;
  /** Muted, after the label. */
  meta?: string;
  /** Dot in front. */
  color?: string;
  value?: string;
  negative?: boolean;
  /** Small text before the value. */
  note?: { text: string; tone: "good" | "warn" };
}

/**
 * One topic of the app on the Overzicht, all the same shape: its name (links to the page), one number with what it
 * means, and a few rows that link to their detail page. More than that belongs on the topic's own page.
 */
export function TopicCard({
  title,
  href,
  amount,
  negative = false,
  description,
  rowsTitle,
  rows,
  empty,
}: {
  title: string;
  href: string;
  amount: string;
  negative?: boolean;
  description: ReactNode;
  rowsTitle?: string;
  rows: TopicRow[];
  /** Instead of the rows when there are none. */
  empty: ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">
          <Link href={href} className="hover:bg-muted/50 -mx-2 flex items-center justify-between rounded-md px-2 py-1 transition-colors">
            {title}
            <ChevronRight className="text-muted-foreground size-4" aria-hidden />
          </Link>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm tabular-nums">
        <div>
          <p className={cn("text-3xl font-semibold", negative && "text-red-400")}>{amount}</p>
          <p className="text-muted-foreground">{description}</p>
        </div>
        {rows.length === 0 ? (
          <p className="text-muted-foreground border-t pt-3">{empty}</p>
        ) : (
          <div className="border-t pt-2">
            {rowsTitle && <p className="text-muted-foreground pb-1 text-xs">{rowsTitle}</p>}
            <ul>
              {rows.map((row) => (
                <li key={row.key}>
                  <Link href={row.href} className="hover:bg-muted/50 -mx-2 flex items-baseline justify-between gap-3 rounded-md px-2 py-1 transition-colors">
                    <span className="flex min-w-0 items-baseline gap-2">
                      {row.color && <span className="size-2 shrink-0 rounded-sm" style={{ background: row.color }} />}
                      <span className="truncate">{row.label}</span>
                      {row.meta && <span className="text-muted-foreground shrink-0 text-xs">{row.meta}</span>}
                    </span>
                    <span className="flex shrink-0 items-baseline gap-2">
                      {row.note && <span className={cn("text-xs", row.note.tone === "good" ? "text-green-400" : "text-amber-400")}>{row.note.text}</span>}
                      {row.value && <span className={cn(row.negative && "text-red-400")}>{row.value}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
