import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CashEntry } from "@/lib/finance/cash";
import { CashEntries, CashMovementForm } from "./cash";

/** Cash on Saldo (`?rekening=contant`): correct the amount, add a withdrawal or deposit, and every movement. */
export function CashSection({ entries, today }: { entries: CashEntry[]; today: string }) {
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Bedrag corrigeren</CardTitle>
            <CardDescription>Geteld: zo veel contant heb je nu (of op dat moment).</CardDescription>
          </CardHeader>
          <CardContent>
            <CashMovementForm kind="set" today={today} />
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
            <CashMovementForm kind="withdrawal" today={today} />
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
            <CashMovementForm kind="deposit" today={today} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Contant: verloop</CardTitle>
          <CardDescription>
            Opnames van de lopende rekening erbij, stortingen naar de rekening en contant betaalde uitgaven eraf; een
            correctie zet het bedrag op wat je echt hebt. Nieuwste eerst, met het saldo erna.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CashEntries entries={entries} />
        </CardContent>
      </Card>
    </>
  );
}
