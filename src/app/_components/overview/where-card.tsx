import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { TopTotal } from "@/lib/finance/insights";
import { money } from "@/lib/format";
import Link from "next/link";
import type { ReactNode } from "react";

const percent = (share: number | null) => (share === null ? "" : `${Math.round(share * 100)}%`);

function TopList({
  title,
  href,
  totals,
  name,
  itemHref,
}: {
  title: string;
  href: string;
  totals: TopTotal[];
  name: (id: number | null) => string;
  /** Its spendings in the termijn. */
  itemHref: (id: number | null) => string;
}) {
  return (
    <div className="min-w-0 space-y-2">
      <h3 className="text-sm font-medium">
        <Link href={href} className="hover:underline">
          {title}
        </Link>
      </h3>
      {totals.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nog niets.</p>
      ) : (
        <ul className="space-y-2 text-sm tabular-nums">
          {totals.map((t) => (
            <li key={String(t.id)} className="space-y-1">
              <div className="flex justify-between gap-3">
                <Link
                  href={itemHref(t.id)}
                  className={t.id === null ? "text-muted-foreground truncate hover:underline" : "truncate hover:underline"}
                >
                  {name(t.id)}
                </Link>
                <span className="shrink-0">
                  {money(t.amount)} <span className="text-muted-foreground inline-block w-10 text-right">{percent(t.share)}</span>
                </span>
              </div>
              <div className="bg-muted h-1.5 rounded-full" aria-hidden>
                <div className="h-1.5 rounded-full bg-blue-500" style={{ width: `${Math.min(100, (t.share ?? 0) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Top categories and counterparties of the termijn, with their share of its total; each links to its spendings. */
export function WhereCard({
  categories,
  counterparties,
  categoryName,
  counterpartyName,
  categoryHref,
  counterpartyHref,
  footer,
}: {
  categories: TopTotal[];
  counterparties: TopTotal[];
  categoryName: (id: number | null) => string;
  counterpartyName: (id: number | null) => string;
  categoryHref: (id: number | null) => string;
  counterpartyHref: (id: number | null) => string;
  footer?: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Waar gaat het heen</CardTitle>
        <CardDescription>Deze termijn, aandeel in het totaal.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
        <TopList
          title="Categorieën"
          href="/uitgaven/categorieen"
          totals={categories}
          name={categoryName}
          itemHref={categoryHref}
        />
        <TopList
          title="Tegenrekeningen"
          href="/uitgaven/tegenrekeningen"
          totals={counterparties}
          name={counterpartyName}
          itemHref={counterpartyHref}
        />
        {footer && <div className="sm:col-span-2 md:col-span-1 lg:col-span-2">{footer}</div>}
      </CardContent>
    </Card>
  );
}
