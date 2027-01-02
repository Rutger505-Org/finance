import { hintClass, Tooltip, TooltipRows } from "@/components/ui/tooltip";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { LeftoverTermSummary } from "@/server/finance/repository";

type Now = NonNullable<LeftoverTermSummary["now"]>;

const signed = (cents: number) => `${cents < 0 ? "−" : "+"} ${money(Math.abs(cents))}`;

/** What's left of Over: planned − spent without a pot. */
export function LeftoverAmount({ over, now }: { over: LeftoverTermSummary; now: Now }) {
  return (
    <Tooltip
      align="end"
      content={
        <TooltipRows
          rows={[
            { label: "Gepland per termijn", value: money(now.available) },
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

/** The pots and Over show their full budget, also when the account can't cover them all: how much is missing. */
export function LeftoverShortfall({ now, potName }: { now: Now; potName: (id: number) => string }) {
  const short = now.shortfall > 0;
  const overspent = now.overspent.map(({ potId, amount }) => `${potName(potId)} ${money(amount)}`);
  if (now.balance < 0) overspent.push(`Over ${money(-now.balance)}`);
  return (
    <p className="mt-3 border-t px-2 pt-3 text-sm tabular-nums">
      <span className="text-red-400">
        {short ? `${money(now.shortfall)} tekort op je lopende rekening` : `Van Over staat nog ${money(now.covered)} op je lopende rekening`}
      </span>{" "}
      <span className="text-muted-foreground">
        {short && (now.balance > 0 ? `voor je potjes, ook als je de ${money(now.balance)} van Over niet uitgeeft` : "voor je potjes")}
        {short ? ". " : "; de rest is al weg. "}
        {overspent.length > 0 && `Te veel uitgegeven: ${overspent.join(", ")}. `}
        {now.difference < 0 && `Er staat ${money(-now.difference)} minder op je rekening dan gepland.`}
      </span>
    </p>
  );
}
