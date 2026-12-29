import { isoDay, parseDay } from "@/lib/finance/dates";
import { settleCandidates } from "@/lib/finance/debts";
import { date, moneyEuros } from "@/lib/format";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import { DebtList } from "./_components/debt-list";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Schuldig" };

const total = (debts: { amount: number }[]) => Math.round(debts.reduce((sum, debt) => sum + debt.amount * 100, 0)) / 100;

/** Schuldig: what someone advanced and still has to be paid back, and what was. */
export default async function DebtsPage() {
  const today = isoDay(getToday());
  const open = await repository.listDebts({ open: true });
  const settled = await repository.listDebts({ open: false });
  const spendings = await repository.listSpendings();
  const lookups = { categories: await repository.listCategories(), outings: await repository.listOutings(), pots: await repository.listPots() };
  const options = Object.fromEntries(
    open.map((debt) => [
      debt.id,
      settleCandidates(debt, spendings).map((s) => ({
        id: s.id,
        label: `${date(parseDay(s.date))} · ${s.description} · ${moneyEuros(s.amount)}`,
      })),
    ]),
  );
  return (
    <>
      <DebtList
        title={open.length > 0 ? `Nog te betalen: ${moneyEuros(total(open))}` : "Nog te betalen"}
        description="Voorgeschoten door iemand anders, tikkie moet nog komen. Is al van je vrij te besteden en het potje af; in de uitgaven telt het pas als je betaalt."
        debts={open}
        lookups={lookups}
        options={options}
        today={today}
      />
      {settled.length > 0 && <DebtList title="Afbetaald" debts={settled} lookups={lookups} today={today} settled />}
    </>
  );
}
