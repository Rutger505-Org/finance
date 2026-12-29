import { AmountTimelineCard, BackLink, BookedLinesCard, FactList, UpcomingCard, type Fact } from "@/app/_components/detail/detail-parts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { constantAmount } from "@/lib/finance/amounts";
import { accountLabel } from "@/lib/finance/balances";
import { upcomingOccurrences } from "@/lib/finance/occurrences";
import { cyclesPerYear } from "@/lib/finance/schedule";
import { cycleLabel, money, relativeDate } from "@/lib/format";
import { incomeHref } from "@/lib/routes";
import { today as getToday, repository } from "@/server/finance";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

const UPCOMING = 6;

type Props = { params: Promise<{ naam: string }> };

const sourceText = {
  auto: "Automatisch: dekt wat er gemiddeld nodig is",
  fixed: "Vast bedrag",
  income: "Het hele inkomen",
} as const;

/** Next hands over the segment still percent-encoded; a stray "%" in it can't be decoded. */
const decoded = (segment: string) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

const findTransfer = async (params: Props["params"]) => {
  const name = decoded((await params).naam);
  return (await repository.transfers(getToday())).find((transfer) => transfer.name === name);
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await findTransfer(params))?.name ?? "Overboeking" };
}

/** Detail of a transfer in the settings (by name): where it goes, how its amount is set, next times, booked lines. */
export default async function TransferPage({ params }: Props) {
  const transfer = await findTransfer(params);
  if (!transfer) notFound();
  const today = getToday();
  // Amounts here are cents (resolved plan transfers).
  const amounts = transfer.amounts ?? constantAmount(transfer.amount);
  const linkedIncome = transfer.source === "income" ? (await repository.getSettings()).transfers.find((t) => t.name === transfer.name) : undefined;
  const incomeId = linkedIncome && typeof linkedIncome.amount === "object" && "income" in linkedIncome.amount ? linkedIncome.amount.income : null;
  const facts: Fact[] = [
    { label: "Naar", value: accountLabel[transfer.account] },
    {
      label: "Bedrag",
      value:
        transfer.source === "income" && incomeId !== null ? (
          <Link href={incomeHref(incomeId)} className="underline">
            {transfer.income ?? "Inkomen"}
          </Link>
        ) : (
          sourceText[transfer.source]
        ),
    },
    { label: "Per keer", value: money(transfer.amount), hint: transfer.source === "auto" ? "voor alle keren" : "de volgende keer" },
    { label: "Per maand, gemiddeld", value: money((transfer.amount * cyclesPerYear(transfer.cycle)) / 12) },
    { label: "Wanneer", value: cycleLabel(transfer.cycle) },
    { label: "Volgende keer", value: relativeDate(transfer.next, today) },
  ];
  return (
    <>
      <BackLink href="/posten#overboekingen" label="Overboekingen" />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0 sm:flex-nowrap">
          <div className="space-y-1">
            <CardTitle className="text-xl">{transfer.name}</CardTitle>
            <CardDescription>
              Overboeking van de lopende rekening. Wijzigen bij{" "}
              <Link href="/posten#overboekingen" className="underline">
                Posten
              </Link>
              .
            </CardDescription>
          </div>
          <div className="text-right">
            <p className="text-3xl font-semibold tabular-nums">{money(transfer.amount)}</p>
            <p className="text-muted-foreground text-sm">per keer</p>
          </div>
        </CardHeader>
        <CardContent>
          <FactList facts={facts} />
        </CardContent>
      </Card>
      <div className="grid gap-6 md:grid-cols-2">
        {transfer.source !== "auto" && (
          <AmountTimelineCard
            amounts={amounts}
            today={today}
            format={money}
            description={transfer.source === "income" ? "Het bedrag van het gekoppelde inkomen." : undefined}
          />
        )}
        <UpcomingCard occurrences={upcomingOccurrences({ amounts, cycle: transfer.cycle }, today, UPCOMING)} today={today} format={money} />
      </div>
      <BookedLinesCard lines={await repository.listBookedLines({ transfer: transfer.name })} />
    </>
  );
}
