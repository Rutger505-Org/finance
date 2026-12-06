import { cn } from "@/lib/utils";
import type { CSSProperties, ReactNode } from "react";

/** Shared look of every chart: sizes, axis text, grid. */
export const CHART_HEIGHT = 260;
export const CHART_PAD = { top: 16, right: 16, bottom: 28, left: 64 };
export const AXIS_TEXT = "fill-muted-foreground text-[11px] tabular-nums";

export interface LegendItem {
  key: string;
  label: string;
  color: string;
  /** line (default), dashed line, dot (a marker) or square (a slice). */
  shape?: "line" | "dashed" | "dot" | "square";
}

/** Legend under a chart. */
export function ChartLegend({ items }: { items: LegendItem[] }) {
  return (
    <ul className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-1.5">
          <Swatch color={item.color} shape={item.shape} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

export function Swatch({ color, shape = "line" }: { color: string; shape?: LegendItem["shape"] }) {
  if (shape === "dot") return <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />;
  if (shape === "square") return <span className="size-3 shrink-0 rounded-sm" style={{ backgroundColor: color }} />;
  return (
    <svg width="16" height="6" aria-hidden className="shrink-0">
      <line x1="0" x2="16" y1="3" y2="3" stroke={color} strokeWidth={2} strokeDasharray={shape === "dashed" ? "4 3" : undefined} />
    </svg>
  );
}

export interface TooltipRow {
  key: string;
  label: string;
  /** Formatted value. */
  value: string;
  color?: string;
  shape?: LegendItem["shape"];
  /** Extra text after the value, e.g. a difference. */
  note?: string;
  tone?: "muted" | "warning";
}

/** Hover box of every chart: a title and label/value rows. */
export function ChartTooltip({ title, rows, style }: { title: string; rows: TooltipRow[]; style?: CSSProperties }) {
  return (
    <div
      className="bg-background pointer-events-none absolute top-2 z-10 rounded-md border px-3 py-2 text-xs tabular-nums shadow-sm"
      style={style}
    >
      <p className="font-medium first-letter:uppercase">{title}</p>
      {rows.map((row) => (
        <p key={row.key} className={cn("flex items-center gap-1.5", row.tone === "muted" && "text-muted-foreground")}>
          {row.color && <Swatch color={row.color} shape={row.shape} />}
          <span>
            {row.label}: {row.value}
            {row.note && <span className={row.tone === "warning" ? "text-amber-700" : undefined}> {row.note}</span>}
          </span>
        </p>
      ))}
    </div>
  );
}

/** What a chart shows without data. */
export function ChartEmpty({ children = "Nog niets." }: { children?: ReactNode }) {
  return <p className="text-muted-foreground text-sm">{children}</p>;
}
