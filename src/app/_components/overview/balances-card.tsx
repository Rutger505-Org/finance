import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { Day } from "@/lib/finance/dates";
import { date, money } from "@/lib/format";
import Link from "next/link";

export interface AccountBalance {
  key: string;
  label: string;
  /** Where its movements are: the account on Saldo or Spaargeld. */
  href: string;
  /** Cents, null without a checkpoint. */
  amount: number | null;
  day: Day | null;
  /** Latest checkpoint minus what the bookings said it should be (cents); null for the first one or without checks. */
  difference?: number | null;
}

/**
 * Latest checkpoint per account (and the cash balance), whether it matches the bookings (hover: checkpoint vs expected),
 * and their sum; `savings`: whether savings accounts are in it.
 */
export function BalancesCard({ accounts, savings }: { accounts: AccountBalance[]; savings: boolean }) {
  const known = accounts.filter((a) => a.amount !== null);
  const total = known.reduce((sum, a) => sum + a.amount!, 0);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Saldo</CardTitle>
        <CardDescription>
          Laatst ingevoerde saldo per rekening{savings ? "" : ", zonder spaarrekeningen (deze situatie gebruikt ze niet)"}.{" "}
          <Link href="/saldo" className="underline">
            Saldo
          </Link>
          {savings && (
            <>
              {" · "}
              <Link href="/spaargeld" className="underline">
                Spaargeld
              </Link>
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="text-sm tabular-nums">
        {known.length === 0 ? (
          <p className="text-muted-foreground">Nog geen saldo ingevoerd.</p>
        ) : (
          <ul className="divide-y">
            {accounts.map((a) => {
              const off = a.difference !== undefined && a.difference !== null && Math.abs(a.difference) >= 1;
              const checked = a.difference !== undefined && a.difference !== null;
              return (
                <li key={a.key}>
                  <Tooltip
                    align="end"
                    className="block"
                    content={
                      a.amount === null
                        ? "Nog geen saldo ingevoerd."
                        : checked
                          ? off
                            ? `Saldo ${money(a.amount)} · verwacht ${money(a.amount - a.difference!)}. Vaak een boeking die nog ontbreekt.`
                            : "Saldo klopt met alle boekingen ervoor."
                          : "Eerste saldo of niet te controleren: niets om mee te vergelijken."
                    }
                  >
                    <Link href={a.href} className="hover:bg-muted/50 -mx-2 flex items-start justify-between gap-3 rounded-md px-2 py-1.5 transition-colors">
                      <span className="min-w-0">
                        <span className="block truncate">{a.label}</span>
                        <span className="text-muted-foreground text-xs">{a.day === null ? "nog geen saldo" : `per ${date(a.day)}`}</span>
                      </span>
                      <span className="flex shrink-0 items-baseline gap-2.5">
                        {checked && (
                          <span className={cn("text-xs", off ? "text-amber-400" : "text-green-400")}>
                            {off ? `${a.difference! > 0 ? "+" : "−"} ${money(Math.abs(a.difference!))}` : "klopt"}
                          </span>
                        )}
                        {a.amount === null ? "–" : money(a.amount)}
                      </span>
                    </Link>
                  </Tooltip>
                </li>
              );
            })}
            <li className="flex justify-between gap-3 py-1.5 font-semibold">
              <span>{savings ? "Totaal vermogen" : "Totaal"}</span>
              <span>{money(total)}</span>
            </li>
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
