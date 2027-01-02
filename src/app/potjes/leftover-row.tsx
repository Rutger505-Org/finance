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

/** The pots and Over show their full budget, also when the account can't cover them all: how much is missing and why. */
export function LeftoverShortfall({ now, potName }: { now: Now; potName: (id: number) => string }) {
  const short = now.shortfall > 0;
  const overspent = now.overspent.map(({ potId, amount }) => `${potName(potId)} ${money(amount)}`);
  if (now.balance < 0) overspent.push(`Over ${money(-now.balance)}`);
  const less = `${money(-now.difference)} minder dan gepland op je rekening`;
  return (
    <p className="mt-3 border-t px-2 pt-3 text-sm tabular-nums">
      <span className="text-red-400">
        {short ? `${money(now.shortfall)} tekort op je lopende rekening` : `Van Over staat nog ${money(now.covered)} op je lopende rekening`}
      </span>{" "}
      <span className="text-muted-foreground">
        {short && (now.balance > 0 ? `voor je potjes, ook als je de ${money(now.balance)} van Over niet uitgeeft` : "voor je potjes")}
        {short ? ". " : "; de rest is al weg. "}
        {overspent.length > 0 && `Te veel uitgegeven: ${overspent.join(", ")}. `}
        {now.difference < 0 && (now.reasons ? <Tooltip
          align="end"
          content={
            <TooltipRows
              rows={[
                ...now.reasons.map(({ reason, amount }) => ({ label: reasonLabels[reason][amount > 0 ? 0 : 1], value: signed(amount) })),
                { label: "Anders dan gepland", value: signed(now.difference), strong: true },
              ]}
            />
          }
        >
          <span className={hintClass}>{less}</span>
        </Tooltip> : less)}
        {now.difference < 0 && "."}
      </span>
    </p>
  );
}
