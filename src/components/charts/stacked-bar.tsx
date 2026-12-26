import { paletteColor } from "@/lib/colors";
import { money } from "@/lib/format";
import type { PieSlice } from "./pie-chart";

// Not `percent` from pie-chart: that module is a client one, its plain exports aren't callable from the server.
const share = (fraction: number): string => `${Math.round(fraction * 100)}%`;

/**
 * One horizontal bar split into parts (cents, only positive drawn) of `total` (default their sum), in the given order;
 * hover on a part shows its name, amount and share, the others fade. Server-renderable: hover is CSS only.
 */
export function StackedBar({ title, parts, total }: { title: string; parts: PieSlice[]; total?: number }) {
  const shown = parts.filter((part) => part.value > 0);
  const whole = total ?? shown.reduce((sum, part) => sum + part.value, 0);
  if (whole <= 0) return null;
  return (
    <div role="img" aria-label={title} className="group/bar flex h-2.5 gap-0.5">
      {shown.map((part, index) => (
        <div
          key={part.key}
          className="group/part relative rounded-sm transition-opacity group-hover/bar:opacity-45 hover:!opacity-100"
          style={{ flexGrow: part.value, flexBasis: 0, background: part.color ?? paletteColor(index) }}
        >
          <span className="bg-background pointer-events-none absolute bottom-full left-0 z-20 mb-1.5 hidden w-max rounded-md border px-3 py-2 text-xs tabular-nums shadow-sm group-hover/part:block">
            <span className="font-medium">{part.label}</span>{" "}
            <span className="text-muted-foreground">
              · {money(part.value)} · {share(part.value / whole)}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}
