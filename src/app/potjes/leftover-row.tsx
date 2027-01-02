import { hintClass, Tooltip, TooltipRows } from "@/components/ui/tooltip";
import type { LeftoverReason } from "@/lib/finance/leftover-term";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { LeftoverTermSummary } from "@/server/finance/repository";

type Now = NonNullable<LeftoverTermSummary["now"]>;

/** Per reason the label when it leaves more and when it leaves less than planned. */
const reasonLabels: Record<LeftoverReason, [more: string, less: string]> = {
  income: ["Meer inkomen", "Minder inkomen"],
  fixed: ["Minder naar vaste lasten", "Meer naar vaste lasten"],
  pots: ["Minder naar potjes", "Meer naar potjes"],
  oneOff: ["Losse inkomsten", "Losse inkomsten"],
  savings: ["Van spaargeld", "Naar spaargeld"],
  cash: ["Contant", "Contant"],
  otherTerm: ["Al eerder betaald", "Betaald voor een andere termijn"],
  start: ["Begin van de termijn en overig", "Begin van de termijn en overig"],
};

const signed = (cents: number) => `${cents < 0 ? "−" : "+"} ${money(Math.abs(cents))}`;

/** What's left of Over, with a tooltip from the planned amount to what was really there to what's left. */
export function LeftoverAmount({ over, now, planned }: { over: LeftoverTermSummary; now: Now; planned: number }) {
  const reasons = now.reasons
    ? now.reasons.map(({ reason, amount }) => ({ label: reasonLabels[reason][amount > 0 ? 0 : 1], value: signed(amount) }))
    : now.available === planned
      ? []
      : [{ label: "Anders dan gepland", value: signed(now.available - planned) }];
  return (
    <Tooltip
      align="end"
      content={
        <TooltipRows
          rows={[
            { label: "Gepland per termijn", value: money(planned) },
            ...reasons,
            { label: "Echt beschikbaar", value: money(now.available), strong: true },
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

/** The pots show their full budget, also when the account can't cover them all: how much is missing and where it went. */
export function LeftoverShortfall({ now, potName }: { now: Now; potName: (id: number) => string }) {
  const parts = now.overspent.map(({ potId, amount }) => `${potName(potId)} ${money(amount)}`);
  if (now.balance < 0) parts.push(`Over ${money(-now.balance)}`);
  return (
    <p className="mt-3 border-t px-2 pt-3 text-sm tabular-nums">
      <span className="text-red-400">{money(now.shortfall)} tekort op je lopende rekening</span>{" "}
      <span className="text-muted-foreground">
        voor wat er nog in je potjes zit. Te veel uitgegeven: {parts.join(", ")}
        {now.balance > 0 && `; Over vangt daar ${money(now.balance)} van op`}.
      </span>
    </p>
  );
}
