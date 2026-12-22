import { currentAmount } from "@/lib/amount-timeline";
import { parseDay } from "@/lib/finance/dates";
import type { PotEstimateDto, PotDto } from "@/lib/finance/schemas";
import { dateYear, moneyEuros } from "@/lib/format";
import { EstimateApply } from "./estimate-apply";

/**
 * A pot's suggested amount per termijn from its history, against what it gets from the next termijn, with a button
 * that applies it from then (a new timeline entry, nothing earlier changes).
 */
export function PotEstimate({ pot, estimate }: { pot: PotDto; estimate: PotEstimateDto | null }) {
  if (!estimate) {
    return <p className="text-muted-foreground text-sm">Nog geen hele termijn met uitgaven: nog geen voorstel.</p>;
  }
  const from = parseDay(estimate.from);
  const planned = currentAmount(pot.amounts, from);
  const differs = Math.round(planned * 100) !== Math.round(estimate.suggested * 100);
  return (
    <div className="space-y-2 text-sm">
      <p>
        <span className="font-medium">Voorstel: {moneyEuros(estimate.suggested)} per termijn</span>{" "}
        <span className="text-muted-foreground">(≈ {moneyEuros(estimate.perWeek)} per week)</span>
      </p>
      <p className="text-muted-foreground">
        Gemiddeld {moneyEuros(estimate.average)} uitgegeven over de laatste {estimate.terms}{" "}
        {estimate.terms === 1 ? "termijn" : "termijnen"}, hoogste {moneyEuros(estimate.highest)}. Vanaf{" "}
        {dateYear(from)} gepland: {moneyEuros(planned)}.
      </p>
      {differs ? (
        <EstimateApply
          potId={pot.id}
          amount={estimate.suggested}
          from={estimate.from}
          label={`${moneyEuros(estimate.suggested)} vanaf ${dateYear(from)}`}
        />
      ) : (
        <p className="text-muted-foreground">Het geplande bedrag past al bij het voorstel.</p>
      )}
    </div>
  );
}
