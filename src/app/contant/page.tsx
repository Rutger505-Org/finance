import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isoDay } from "@/lib/finance/dates";
import { moneyEuros } from "@/lib/format";
import { cn } from "@/lib/utils";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import { CashEntries, CashMovementForm } from "./cash";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Contant" };

export default function CashPage() {
  const today = getToday();
  const { balance, entries } = repository.cashSummary(today);

  return (
    <>
      <h1 className="text-2xl font-semibold">Contant</h1>

      <Card>
        <CardHeader>
          <CardTitle>Saldo</CardTitle>
          <CardDescription>
            Contant geld: opnames van de lopende rekening erbij, stortingen naar de rekening en contant betaalde uitgaven eraf. Een correctie zet het
            bedrag op wat je echt hebt.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className={cn("text-3xl font-semibold tabular-nums", balance < 0 && "text-red-700")}>{moneyEuros(balance)}</p>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Bedrag corrigeren</CardTitle>
            <CardDescription>Geteld: zo veel contant heb je nu (of op dat moment).</CardDescription>
          </CardHeader>
          <CardContent>
            <CashMovementForm kind="set" today={isoDay(today)} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Opname toevoegen</CardTitle>
            <CardDescription>
              Geld van de lopende rekening naar contant. Pinautomaat-regels uit het afschrift worden normaal geboekt.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CashMovementForm kind="withdrawal" today={isoDay(today)} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Naar rekening</CardTitle>
            <CardDescription>
              Contant geld terug op de lopende rekening, bijvoorbeeld overgemaakt voor contant dat je gaf. Regels uit het
              afschrift worden normaal geboekt.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CashMovementForm kind="deposit" today={isoDay(today)} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Verloop</CardTitle>
          <CardDescription>Opnames, stortingen, correcties en contante uitgaven, nieuwste eerst, met het saldo erna.</CardDescription>
        </CardHeader>
        <CardContent>
          <CashEntries entries={entries} />
        </CardContent>
      </Card>
    </>
  );
}
