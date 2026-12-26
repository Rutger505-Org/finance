import { currentAmount } from "@/lib/amount-timeline";
import { parseDay } from "@/lib/finance/dates";
import type { PotEstimateDto, PotDto } from "@/lib/finance/schemas";
import { dateRange, dateYear, moneyEuros } from "@/lib/format";
import { EstimateApply } from "./estimate-apply";

/** "(€ 110,20 + € 96,40) ÷ 2 = € 103,30": how the suggestion's average comes about. */
export function estimateSum(estimate: PotEstimateDto): string {
  const parts = estimate.basis.map((t) => moneyEuros(t.spent));
  const average = moneyEuros(estimate.average);
  return parts.length === 1 ? `${parts[0]} (1 termijn)` : `(${parts.join(" + ")}) ÷ ${parts.length} = ${average}`;
}

/** The termijnen of a suggestion with what was spent, and the sum; for a tooltip or the pot page. */
export function EstimateBasis({ estimate }: { estimate: PotEstimateDto }) {
  return (
    <span className="block space-y-1">
      <span className="grid grid-cols-[auto_auto] gap-x-5">
        {estimate.basis.map((t) => (
          <span key={t.start} className="contents">
            <span className="text-muted-foreground">{dateRange(parseDay(t.start), parseDay(t.end))}</span>
            <span className="text-right">{moneyEuros(t.spent)}</span>
          </span>
        ))}
      </span>
      <span className="block">{estimateSum(estimate)}</span>
      <span className="text-muted-foreground block">Naar boven afgerond: {moneyEuros(estimate.suggested)}</span>
    </span>
  );
}

/**
 * A pot's suggested amount per termijn: the average of the last two complete termijnen, shown as the sum it comes from,
 * against what it gets from the next termijn, with a button that applies it from then (a new timeline entry, nothing
 * earlier changes).
 */
export function PotEstimate({ pot, estimate }: { pot: PotDto; estimate: PotEstimateDto | null }) {
  if (!estimate) {
    return <p className="text-muted-foreground text-sm">Nog geen hele termijn met uitgaven: nog geen voorstel.</p>;
  }
  const from = parseDay(estimate.from);
  const planned = currentAmount(pot.amounts, from);
  const differs = Math.round(planned * 100) !== Math.round(estimate.suggested * 100);
  const count = estimate.basis.length;
  return (
    <div className="space-y-3 text-sm">
      <p>
        <span className="text-2xl font-semibold tabular-nums">{moneyEuros(estimate.suggested)}</span>{" "}
        <span className="text-muted-foreground">
          per termijn vanaf {dateYear(from)} (≈ {moneyEuros(estimate.perWeek)} per week)
        </span>
      </p>
      <div className="space-y-1 rounded-md border p-3 tabular-nums">
        <p className="text-muted-foreground">
          {count === 1 ? "Uitgegeven in de vorige termijn (meer is er nog niet):" : `Gemiddelde van de vorige ${count} termijnen:`}
        </p>
        <EstimateBasis estimate={estimate} />
      </div>
      <p className="text-muted-foreground">Nu gepland vanaf {dateYear(from)}: {moneyEuros(planned)}.</p>
      {differs ? (
        <EstimateApply potId={pot.id} amount={estimate.suggested} from={estimate.from} label="Toepassen" />
      ) : (
        <p className="text-muted-foreground">Het geplande bedrag is al gelijk aan het voorstel.</p>
      )}
    </div>
  );
}
