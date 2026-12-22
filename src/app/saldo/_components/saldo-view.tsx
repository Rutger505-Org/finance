"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { matches } from "@/lib/finance/balances";
import { parseDay } from "@/lib/finance/dates";
import { date, money, moneyEuros } from "@/lib/format";
import { cn } from "@/lib/utils";
import { BalanceChart } from "@/components/charts";
import { ParamPicker } from "@/components/pickers";
import { withParams } from "@/lib/url";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ChangeNote } from "./change-note";
import { ACCOUNT_PARAM, CASH_KEY, type AccountView } from "./types";

const when = (iso: string, time: string | null) =>
  `${date(parseDay(iso))}${time ? ` ${time}` : ""}`;

function Difference({ value }: { value: number | null }) {
  if (value === null)
    return <span className="text-muted-foreground">eerste checkpoint</span>;
  if (matches(value)) return <span className="text-emerald-400">klopt</span>;
  return (
    <span className="text-amber-400">
      {money(Math.abs(value))} {value > 0 ? "meer" : "minder"} dan verwacht
    </span>
  );
}

/**
 * Per account: expected balance now, a chart of the last two termijnen and what changed since the last checkpoint.
 * Cash gets a tile right after the first account; selecting it (`CASH_KEY`) shows only the tiles, the page adds the
 * cash section. The shown account is `selected` (`?rekening=`, the first view's key is the default).
 */
export function SaldoView({
  views,
  selected,
  cashBalance,
}: {
  views: AccountView[];
  selected: string;
  /** Euros. */
  cashBalance: number;
}) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const cashSelected = selected === CASH_KEY;
  const view = views.find((v) => v.key === selected) ?? views[0];
  const valueOf = (key: string) => (key === views[0].key ? null : key);
  const href = (key: string) => withParams(pathname, search, { [ACCOUNT_PARAM]: valueOf(key) });
  const last = view.checkpoints[0];
  const tileClass = (active: boolean) =>
    cn(
      "bg-card hover:bg-muted/50 rounded-xl border p-4 text-left shadow-sm transition-colors",
      active && "border-foreground/30",
    );
  const cashTile = (
    <Link
      key={CASH_KEY}
      href={href(CASH_KEY)}
      scroll={false}
      aria-current={cashSelected ? "page" : undefined}
      className={tileClass(cashSelected)}
    >
      <p className="text-muted-foreground text-sm">Contant</p>
      <p className={cn("text-2xl font-semibold tabular-nums", cashBalance < 0 && "text-red-400")}>
        {moneyEuros(cashBalance)}
      </p>
      <p className="text-muted-foreground mt-1 text-xs">In je portemonnee, geen checkpoints</p>
    </Link>
  );
  const options = views.map((v) => ({ value: valueOf(v.key), label: v.label }));
  options.splice(1, 0, { value: CASH_KEY, label: "Contant" });

  return (
    <>
      <ParamPicker
        param={ACCOUNT_PARAM}
        label="Rekening"
        value={cashSelected ? CASH_KEY : valueOf(view.key)}
        options={options}
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {views.flatMap((v, index) => {
          const latest = v.checkpoints[0];
          const active = !cashSelected && v.key === view.key;
          const tile = (
            <Link
              key={v.key}
              href={href(v.key)}
              scroll={false}
              aria-current={active ? "page" : undefined}
              className={tileClass(active)}
            >
              <p className="text-muted-foreground text-sm">{v.label}</p>
              <p className="text-2xl font-semibold tabular-nums">
                {v.expected === null ? "–" : money(v.expected)}
              </p>
              <p className="text-muted-foreground mt-1 text-xs">
                {latest ? (
                  <>
                    Checkpoint {when(latest.date, latest.time)}:{" "}
                    {money(latest.amount)} ·{" "}
                    <Difference value={latest.difference} />
                  </>
                ) : (
                  "Nog geen checkpoint"
                )}
              </p>
            </Link>
          );
          return index === 0 ? [tile, cashTile] : [tile];
        })}
      </div>
      {!cashSelected && (
        <Card>
          <CardHeader>
            <CardTitle>{view.label}: afgelopen 2 termijnen</CardTitle>
            <CardDescription>
              Verwacht saldo aan het eind van elke dag; bij elk checkpoint begint
              het opnieuw.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <BalanceChart key={view.key} points={view.points} checkpoints={view.checkpoints} />
            {last && (
              <div className="space-y-1 text-sm tabular-nums">
                <p className="font-medium">Sinds het laatste checkpoint</p>
                <p className="flex justify-between">
                  <span>Checkpoint {when(last.date, last.time)}</span>
                  <span>{money(last.amount)}</span>
                </p>
                {view.since.map((group) => (
                  <details key={group.kind} className="group">
                    <summary className="flex cursor-pointer list-none justify-between">
                      <span>
                        <span className="text-muted-foreground mr-1 inline-block transition-transform group-open:rotate-90">
                          ›
                        </span>
                        {group.label} ({group.items.length})
                      </span>
                      <span>{money(group.total)}</span>
                    </summary>
                    <ul className="text-muted-foreground mt-1 mb-2 space-y-0.5 pl-4 text-xs">
                      {group.items.map((item, index) => (
                        <li key={index} className="flex justify-between gap-4">
                          <span className="truncate">
                            {when(item.date, item.time)} · {item.name}
                            <ChangeNote change={item} />
                          </span>
                          <span>{money(item.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
                <p className="flex justify-between border-t pt-1 font-medium">
                  <span>Verwacht nu</span>
                  <span>
                    {view.expected === null ? "–" : money(view.expected)}
                  </span>
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}
