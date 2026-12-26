import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

/**
 * Hover (and keyboard focus) box with the same look as the chart tooltips: explains how a number is built. Pure CSS,
 * so it works in server components. `side` above or below the trigger, `align` from its left or right edge.
 */
export function Tooltip({
  content,
  children,
  side = "top",
  align = "start",
  className,
  as: Wrapper = "span",
}: {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "bottom";
  align?: "start" | "end";
  className?: string;
  /** `div` when the trigger holds block content. */
  as?: "span" | "div";
}) {
  return (
    <Wrapper className={cn("group/tip relative", className)} tabIndex={0}>
      {children}
      <span
        role="tooltip"
        className={cn(
          "bg-background pointer-events-none absolute z-20 hidden w-max max-w-80 rounded-md border px-3 py-2 text-left text-xs font-normal whitespace-normal text-foreground tabular-nums shadow-sm group-hover/tip:block group-focus-visible/tip:block",
          side === "top" ? "bottom-full mb-1.5" : "top-full mt-1.5",
          align === "start" ? "left-0" : "right-0",
        )}
      >
        {content}
      </span>
    </Wrapper>
  );
}

/** Underline that marks text with a tooltip. */
export const hintClass = "underline decoration-dotted decoration-neutral-600 underline-offset-[3px]";

/** Label/value rows inside a tooltip. */
export function TooltipRows({ rows }: { rows: { label: ReactNode; value: ReactNode; strong?: boolean }[] }) {
  return (
    <span className="grid grid-cols-[auto_auto] gap-x-5">
      {rows.map((row, index) => (
        <span key={index} className="contents">
          <span className={row.strong ? "font-medium" : "text-muted-foreground"}>{row.label}</span>
          <span className={cn("text-right", row.strong && "font-medium")}>{row.value}</span>
        </span>
      ))}
    </span>
  );
}
