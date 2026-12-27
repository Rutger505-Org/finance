import { currentAmount } from "@/lib/amount-timeline";
import { parseDay } from "@/lib/finance/dates";
import type { PotEstimateDto, PotDto } from "@/lib/finance/schemas";
import { dateRange, dateYear, moneyEuros } from "@/lib/format";
import { hintClass, Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { ESTIMATE_TERMS } from "@/lib/finance/trends";
import { InfoTip } from "@/components/ui/info-tip";
import { EstimateApply } from "./estimate-apply";

/** The "i" next to "Voorstel": how the suggested amount works. */
export function EstimateInfo() {
  return (
    <InfoTip label="Hoe werkt het voorstel?">
      <span className="block space-y-1">
        <span className="block font-medium">Voorgesteld bedrag per termijn</span>
        <span className="block">
          Het gemiddelde van wat je er de laatste {ESTIMATE_TERMS} hele termijnen uit uitgaf, naar boven afgerond op hele euro’s.
        </span>
        <span className="block">Toepassen verandert het bedrag vanaf de volgende termijn; eerder blijft alles gelijk.</span>
        <span className="text-muted-foreground block">– = nog geen hele termijn om van uit te gaan. ✓ = je bedrag is al gelijk.</span>
      </span>
    </InfoTip>
  );
}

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

/** A table cell's suggestion: a button that applies it when it differs from what's planned, hover shows the sum. */
export function EstimateCell({ pot, estimate }: { pot: PotDto; estimate: PotEstimateDto | null }) {
  if (!estimate) return <span className="text-muted-foreground">–</span>;
  const from = parseDay(estimate.from);
  const differs = Math.round(currentAmount(pot.amounts, from) * 100) !== Math.round(estimate.suggested * 100);
  const tip = (
    <>
      <span className="block font-medium">
        {moneyEuros(estimate.suggested)} per termijn vanaf {dateYear(from)}
      </span>
      <EstimateBasis estimate={estimate} />
    </>
  );
  return (
    <Tooltip content={tip} align="end" as="div" className="inline-block">
      {differs ? (
        <EstimateApply potId={pot.id} amount={estimate.suggested} from={estimate.from} label={`${moneyEuros(estimate.suggested)} · Toepassen`} />
      ) : (
        <span className={cn("text-muted-foreground", hintClass)}>{moneyEuros(estimate.suggested)} ✓</span>
      )}
    </Tooltip>
  );
}
