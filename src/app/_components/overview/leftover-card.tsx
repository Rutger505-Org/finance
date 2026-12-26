import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { hintClass, Tooltip, TooltipRows } from "@/components/ui/tooltip";
import type { Day } from "@/lib/finance/dates";
import type { Overview } from "@/lib/finance/plan";
import { date, money } from "@/lib/format";
import { cn } from "@/lib/utils";
import Link from "next/link";
import type { ReactNode } from "react";
import { LeftoverAccountSelect } from "./leftover-account-select";

const sum = (items: { amount: number }[]) => items.reduce((total, item) => total + item.amount, 0);

/**
 * "Over" (`Overview.current.leftover`): money on the current account without a destination, built up line by line
 * (each with a tooltip saying where it comes from), and the savings account it goes to (settings).
 */
export function LeftoverCard({
  current,
  potName,
  accounts,
  accountId,
  today,
}: {
  current: Overview["current"];
  potName: (id: number) => string;
  accounts: { id: number; name: string }[];
  accountId: number | null;
  today: Day;
}) {
  if (!current) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Over</CardTitle>
          <CardDescription>
            Nog niet te berekenen: er is nog geen saldo van je lopende rekening. Voer er een in bij{" "}
            <Link href="/saldo" className="underline">
              Saldo
            </Link>
            .
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }
  const account = accounts.find((a) => a.id === accountId);
  const flow = sum(current.additions) - sum(current.deductions);
  const reserved = sum(current.reserves);
  const until = current.periodEnd === undefined ? "vandaag" : date(current.periodEnd - 1);
  const rows: { label: ReactNode; amount: number; sign?: boolean; tip: ReactNode }[] = [
    {
      label: (
        <>
          Lopende rekening <span className="text-muted-foreground">({current.date === today ? "vandaag" : date(current.date)})</span>
        </>
      ),
      amount: current.balance,
      tip: "Laatste saldo. Uitgaven daarna staan nog op de rekening: hun geld zit nog in het potje hieronder.",
    },
  ];
  if (flow !== 0) {
    rows.push({
      label: `Nog in en uit t/m ${until}`,
      amount: flow,
      sign: true,
      tip: (
        <TooltipRows
          rows={[
            ...current.additions.map((m) => ({ label: `${m.name} · ${date(m.day)}`, value: `+ ${money(m.amount)}` })),
            ...current.deductions.map((m) => ({ label: `${m.name} · ${date(m.day)}`, value: `− ${money(m.amount)}` })),
          ]}
        />
      ),
    });
  }
  rows.push({
    label: "Nog in lopende potjes",
    amount: -reserved,
    sign: true,
    tip:
      current.reserves.length === 0 ? (
        "Geen lopend potje houdt nog geld vast deze termijn."
      ) : (
        <TooltipRows rows={current.reserves.map((r) => ({ label: potName(r.potId), value: money(r.amount) }))} />
      ),
  });
  if (current.toWithdraw !== 0) {
    rows.push({
      label: "Nog terug van buffer",
      amount: current.toWithdraw,
      sign: true,
      tip: "Aankopen uit spaarpotjes, betaald van lopend, nog niet teruggeboekt van de bufferrekening.",
    });
  }
  if (current.early.length > 0) {
    rows.push({
      label: "Al binnen voor volgende termijn",
      amount: -sum(current.early),
      sign: true,
      tip: <TooltipRows rows={current.early.map((e) => ({ label: `${e.name} · ${date(e.day)}`, value: money(e.amount) }))} />,
    });
  }
  if (current.toPay.length > 0) {
    rows.push({
      label: "Nog te betalen vaste lasten",
      amount: -sum(current.toPay),
      sign: true,
      tip: <TooltipRows rows={current.toPay.map((p) => ({ label: `${p.name} · ${date(p.day)}`, value: money(p.amount) }))} />,
    });
  }
  if (current.toBuffer > 0) {
    rows.push({
      label: "Nog naar buffer",
      amount: -current.toBuffer,
      sign: true,
      tip: "Hoort bij je spaarpotjes, maar staat nog niet op de bufferrekening.",
    });
  }
  if (current.toFixed > 0) {
    rows.push({
      label: "Nog naar vaste lasten",
      amount: -current.toFixed,
      sign: true,
      tip: "Binnengekomen inkomen dat volgens je afschriften nog niet helemaal is overgeboekt.",
    });
  }
  const over = current.leftover;
  return (
    <Card>
      <CardHeader>
        <CardDescription>Over op je lopende rekening</CardDescription>
        <CardTitle className={cn("text-4xl tabular-nums", over < 0 && "text-red-400")}>{money(over)}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm tabular-nums">
        <ul>
          {rows.map((row, index) => (
            <li key={index} className="border-b">
              <Tooltip content={row.tip} className="hover:bg-muted/50 -mx-2 flex justify-between gap-3 rounded-sm px-2 py-1.5 transition-colors">
                <span className={hintClass}>{row.label}</span>
                <span>
                  {row.sign ? (row.amount < 0 ? "− " : "+ ") : ""}
                  {money(row.sign ? Math.abs(row.amount) : row.amount)}
                </span>
              </Tooltip>
            </li>
          ))}
          <li className="flex justify-between gap-3 pt-2 font-semibold">
            <span>Over</span>
            <span className={cn(over < 0 && "text-red-400")}>{money(over)}</span>
          </li>
        </ul>
        {accounts.length > 0 ? (
          <LeftoverAccountSelect accounts={accounts} selected={account?.id ?? null} />
        ) : (
          <p className="text-muted-foreground">
            Voeg je spaarrekening toe bij{" "}
            <Link href="/spaargeld" className="underline">
              Spaargeld
            </Link>{" "}
            om te kiezen waar dit heen gaat.
          </p>
        )}
        <p className="text-muted-foreground">
          {over < 0
            ? "Tekort: potjes en vaste lasten hebben meer nodig dan er op je rekening staat."
            : "Vrij te besteden: uitgaven zonder potje gaan hiervan af. Wat aan het eind van de termijn over is, ook uit lopende potjes, gaat naar je spaarrekening."}
        </p>
      </CardContent>
    </Card>
  );
}
