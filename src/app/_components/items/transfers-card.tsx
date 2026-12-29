import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { accountLabel } from "@/lib/finance/balances";
import { isoDay } from "@/lib/finance/dates";
import { date, money } from "@/lib/format";
import { transferHref } from "@/lib/routes";
import { repository } from "@/server/finance";
import Link from "next/link";
import { SettingsForm } from "./settings-form";

/** Transfers to the fixed-costs and buffer accounts; shown on Posten. */
export async function TransfersCard({ today }: { today: number }) {
  const transfers = await repository.transfers(today);
  const amounts = transfers.map((t) => money(t.amount));
  const { monthly } = await repository.overview(today);
  const buffer = transfers.filter((t) => t.account === "buffer");
  return (
    <Card id="overboekingen" className="scroll-mt-4">
      <CardHeader>
        <CardTitle>Overboekingen</CardTitle>
        <CardDescription>
          Wanneer en hoeveel je automatisch van je lopende rekening overboekt. Naar vaste lasten: vaste bedragen en hele
          inkomens tellen eerst; automatische overboekingen dekken de rest van wat er gemiddeld nodig is, op de cent.
          Naar de buffer: automatisch is de inleg van de actieve{" "}
          <Link href="/potjes" className="underline">
            spaarpotjes
          </Link>
          , verdeeld over de automatische bufferoverboekingen.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1 text-sm tabular-nums">
          <p className="flex justify-between">
            <span>Naar vaste lasten, gemiddeld per maand</span>
            <span>{money(monthly.transfer)}</span>
          </p>
          {buffer.length > 0 && (
            <>
              <p className="flex justify-between">
                <span>Naar buffer, gemiddeld per maand</span>
                <span>{money(monthly.buffer)}</span>
              </p>
            </>
          )}
        </div>
        <ul className="divide-y text-sm tabular-nums">
          {transfers.map((t) => (
            <li key={t.name} className="flex items-start justify-between gap-3 py-1.5">
              <span className="min-w-0">
                <Link href={transferHref(t.name)} className="block truncate font-medium hover:underline">
                  {t.name}
                </Link>
                <span className="text-muted-foreground text-xs">
                  naar {accountLabel[t.account].toLowerCase()} · volgende {date(t.next)}
                </span>
              </span>
              <span className="shrink-0">{money(t.amount)} per keer</span>
            </li>
          ))}
        </ul>
        <SettingsForm settings={await repository.getSettings()} incomes={await repository.listIncomes()} amounts={amounts} today={isoDay(today)} />
      </CardContent>
    </Card>
  );
}
