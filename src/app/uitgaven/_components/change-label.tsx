import type { Change } from "@/lib/finance/outing-overview";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * A spending change: ↑ + amount in red (spent more, worse), ↓ in green (less, better), = or – (no data) muted.
 */
export function ChangeLabel({ change, className }: { change: Change | null; className?: string }) {
  if (change === null) return <span className={cn("text-muted-foreground", className)}>–</span>;
  if (change.direction === "same") return <span className={cn("text-muted-foreground", className)}>= {money(0)}</span>;
  const up = change.direction === "up";
  return (
    <span
      className={cn(up ? "text-red-400" : "text-emerald-400", className)}
      title={up ? "Meer uitgegeven" : "Minder uitgegeven"}
    >
      {up ? "↑" : "↓"} {money(Math.abs(change.diff))}
    </span>
  );
}
