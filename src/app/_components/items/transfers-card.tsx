import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isoDay } from "@/lib/finance/dates";
import { money } from "@/lib/format";
import { repository } from "@/server/finance";
import Link from "next/link";
import { SettingsForm } from "./settings-form";

/** Transfers to the fixed-costs and buffer accounts; shown on Posten. */
export function TransfersCard({ today }: { today: number }) {
  const transfers = repository.transfers(today);
  const amounts = transfers.map((t) => money(t.amount));
  const { monthly } = repository.overview(today);
  const buffer = transfers.filter((t) => t.account === "buffer");
  return (
    <Card>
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
              {buffer.map((t) => (
                <p key={t.name} className="text-muted-foreground flex justify-between">
                  <span>{t.name}</span>
                  <span>{money(t.amount)} per keer</span>
                </p>
              ))}
            </>
          )}
        </div>
        <SettingsForm settings={repository.getSettings()} incomes={repository.listIncomes()} amounts={amounts} today={isoDay(today)} />
      </CardContent>
    </Card>
  );
}
