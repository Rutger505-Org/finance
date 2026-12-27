import { Info } from "lucide-react";
import type { ReactNode } from "react";
import { Tooltip } from "./tooltip";

/** An "i" that explains the label it follows; hover, or tap on a phone. */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip side="bottom" align="end" className="inline-flex align-middle" content={children}>
      <Info className="text-muted-foreground size-3.5" role="img" aria-label={label} />
    </Tooltip>
  );
}
