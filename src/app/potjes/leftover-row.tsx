import { hintClass, Tooltip, TooltipRows } from "@/components/ui/tooltip";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { LeftoverTermSummary } from "@/server/finance/repository";

type Now = NonNullable<LeftoverTermSummary["now"]>;
type PotName = (id: number) => string;

const signed = (cents: number) => `${cents < 0 ? "−" : "+"} ${money(Math.abs(cents))}`;

/** What's left of Over: planned − overspent pots − spent without a pot. */
export function LeftoverAmount({ over, now, potName }: { over: LeftoverTermSummary; now: Now; potName: PotName }) {
  return (
    <Tooltip
      align="end"
      content={
        <TooltipRows
          rows={[
            { label: "Gepland per termijn", value: money(now.planned) },
            ...now.overspent.map(({ potId, amount }) => ({ label: `Te veel uitgegeven: ${potName(potId)}`, value: signed(-amount) })),
            ...(now.overspent.length > 0 ? [{ label: "Beschikbaar", value: money(now.available), strong: true }] : []),
            { label: "Uitgegeven zonder potje", value: signed(-over.spent) },
            ...(over.owed !== 0 ? [{ label: "Nog schuldig", value: signed(-over.owed) }] : []),
            { label: "Over", value: money(now.balance), strong: true },
          ]}
        />
      }
    >
      <span className={cn(hintClass, now.balance < 0 && "text-red-400")}>{money(now.balance)}</span>
    </Tooltip>
  );
}

/** Under the table: which overspent pots made Over smaller, and what the account misses for the pots and Over. */
export function LeftoverNotes({ now, potName }: { now: Now; potName: PotName }) {
  const short = now.shortfall > 0;
  const uncovered = now.covered < now.balance;
  if (now.overspent.length === 0 && !short && !uncovered) return null;
  const why = [
    ...(now.balance < 0 ? [`Over staat ${money(-now.balance)} in de min`] : []),
    ...(now.difference < 0 ? [`er staat ${money(-now.difference)} minder op je rekening dan gepland`] : []),
  ];
  return (
    <div className="text-muted-foreground mt-3 space-y-1 border-t px-2 pt-3 text-sm tabular-nums">
      {now.overspent.length > 0 && (
        <p>
          Over was {money(now.planned)}, maar is nu <span className="text-foreground">{money(now.available)}</span> door te veel uitgeven:{" "}
          {now.overspent.map(({ potId, amount }) => `${potName(potId)} ${money(amount)}`).join(", ")}.
        </p>
      )}
      {short ? (
        <p>
          <span className="text-red-400">{money(now.shortfall)} tekort op je lopende rekening</span> voor je potjes: {why.join(" en ")}.
        </p>
      ) : (
        uncovered && (
          <p>
            <span className="text-red-400">Van Over staat nog {money(now.covered)} op je lopende rekening</span>; de rest is al weg.
          </p>
        )
      )}
    </div>
  );
}
