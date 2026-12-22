import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { TermNet } from "@/lib/finance/budget";
import { moneyEuros } from "@/lib/format";
import { cn } from "@/lib/utils";
import Link from "next/link";
import type { ReactNode } from "react";

const signed = (euros: number) => (euros > 0 ? `+${moneyEuros(euros)}` : moneyEuros(euros));

/** Net result of a termijn without savings accounts (`termNet`): in − out, + or −. */
export function TermNetCard({
  net,
  label,
  isCurrent,
  links,
}: {
  net: TermNet;
  label: string;
  isCurrent: boolean;
  links: { incomes: string; fixedCosts: string; oneOff: string; spent: string };
}) {
  const row = (name: ReactNode, value: number) => (
    <p className="flex justify-between gap-3">
      <span>{name}</span>
      <span>{moneyEuros(value)}</span>
    </p>
  );
  const link = (href: string, name: string) => (
    <Link href={href} className="hover:underline">
      {name}
    </Link>
  );
  return (
    <Card>
      <CardHeader>
        <CardDescription>Netto {label}</CardDescription>
        <CardTitle className={cn("text-2xl tabular-nums", net.net < 0 ? "text-red-700" : "text-green-700")}>
          {signed(net.net)}
        </CardTitle>
        <CardDescription>
          Wat binnenkomt min wat eruit gaat, zonder spaarrekeningen. Inkomsten en vaste lasten van de hele termijn
          {isCurrent ? ", uitgaven tot nu" : ""}; geld naar spaarpotjes blijft van jou en telt niet als uitgave.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-1 text-sm tabular-nums">
        {row(link(links.incomes, "Inkomsten"), net.incomes)}
        {net.oneOffIncomes !== 0 && row(link(links.oneOff, "Losse inkomsten"), net.oneOffIncomes)}
        {row(link(links.fixedCosts, "Vaste lasten"), -net.fixedCosts)}
        {row(link(links.spent, "Uitgegeven"), -net.spent)}
        <p className="flex justify-between gap-3 border-t pt-1 text-base font-medium">
          <span>Netto</span>
          <span className={cn(net.net < 0 && "text-red-700")}>{signed(net.net)}</span>
        </p>
      </CardContent>
    </Card>
  );
}
