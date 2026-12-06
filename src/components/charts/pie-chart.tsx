"use client";

import { paletteColor } from "@/lib/colors";
import { money } from "@/lib/format";
import { useState } from "react";
import { ChartEmpty, ChartTooltip } from "./parts";

export interface PieSlice {
  key: string;
  label: string;
  /** Cents; only positive slices are drawn. */
  value: number;
  /** Overrides the palette color. */
  color?: string;
}

const RADIUS = 80;
const CENTER = 100;

function point(fraction: number): [number, number] {
  const angle = fraction * 2 * Math.PI - Math.PI / 2;
  return [CENTER + RADIUS * Math.cos(angle), CENTER + RADIUS * Math.sin(angle)];
}

export const percent = (fraction: number): string => `${(fraction * 100).toFixed(1).replace(".", ",")}%`;

/**
 * Pie chart of positive values (cents), largest slice first, colored from the shared palette in that order unless a
 * slice has its own color. Hover shows the slice; `legend` lists the slices next to it.
 */
export function PieChart({
  slices,
  title,
  legend = true,
}: {
  slices: PieSlice[];
  title: string;
  /** List of slices next to the pie; off when the page shows its own (then give slices their color). */
  legend?: boolean;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const visible = slices.filter((slice) => slice.value > 0).sort((a, b) => b.value - a.value);
  const total = visible.reduce((sum, slice) => sum + slice.value, 0);
  if (total <= 0) return <ChartEmpty />;

  const starts = visible.map((_, index) => visible.slice(0, index).reduce((sum, s) => sum + s.value, 0) / total);
  const arcs = visible.map((slice, index) => {
    const fraction = slice.value / total;
    const start = starts[index];
    const [x1, y1] = point(start);
    const [x2, y2] = point(start + fraction);
    const path =
      fraction >= 0.9999
        ? null
        : `M ${CENTER} ${CENTER} L ${x1} ${y1} A ${RADIUS} ${RADIUS} 0 ${fraction > 0.5 ? 1 : 0} 1 ${x2} ${y2} Z`;
    return { ...slice, fraction, color: slice.color ?? paletteColor(index), path };
  });
  const hovered = arcs.find((arc) => arc.key === hover);

  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-start">
      <div className="relative shrink-0">
        <svg viewBox="0 0 200 200" className="size-48" role="img" aria-label={title} onPointerLeave={() => setHover(null)}>
          {arcs.map((arc) => {
            const props = {
              fill: arc.color,
              className: "stroke-background",
              strokeWidth: 1,
              opacity: hover === null || hover === arc.key ? 1 : 0.55,
              onPointerEnter: () => setHover(arc.key),
              onPointerDown: () => setHover(arc.key),
            };
            return arc.path ? (
              <path key={arc.key} d={arc.path} {...props} />
            ) : (
              <circle key={arc.key} cx={CENTER} cy={CENTER} r={RADIUS} {...props} />
            );
          })}
        </svg>
        {hovered && (
          <ChartTooltip
            title={hovered.label}
            rows={[{ key: "value", label: "Bedrag", value: money(hovered.value), note: `(${percent(hovered.fraction)})` }]}
            style={{ left: "50%", transform: "translateX(-50%)" }}
          />
        )}
      </div>
      {legend && (
        <ul className="grid w-full min-w-0 grid-cols-1 gap-1 text-sm tabular-nums sm:w-auto sm:flex-1">
          {arcs.map((arc) => (
            <li key={arc.key} className="flex items-center gap-2">
              <span className="size-3 shrink-0 rounded-sm" style={{ backgroundColor: arc.color }} />
              <span className="min-w-0 flex-1 truncate">{arc.label}</span>
              <span className="text-muted-foreground">{percent(arc.fraction)}</span>
              <span className="w-20 shrink-0 text-right font-medium">{money(arc.value)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
