import { cn } from "@/lib/utils";

/** Small tag on a spending paid with cash: it comes off the cash balance, not the current account. */
export function CashMarker({ className }: { className?: string }) {
  return (
    <span
      className={cn("rounded bg-amber-500/15 px-1.5 py-0.5 text-xs font-normal text-amber-400", className)}
      title="Contant betaald: telt niet mee op de lopende rekening"
    >
      contant
    </span>
  );
}
