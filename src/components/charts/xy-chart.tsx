"use client";

import { labelIndices, moneyTicks, scaleLinear, scaleLog } from "@/lib/chart";
import { useEffect, useId, useRef, useState } from "react";
import { AXIS_TEXT, CHART_HEIGHT, CHART_PAD, ChartLegend, ChartTooltip, type LegendItem, type TooltipRow } from "./parts";

export interface XYLine {
  key: string;
  color: string;
  points: { x: number; y: number }[];
  dashed?: boolean;
  /** A dot on every point. */
  dots?: boolean;
  /** No line between the points (with `dots`: loose events, `DotChart`). */
  noLine?: boolean;
  /** Gradient fill under the line. */
  area?: boolean;
}

export interface XYMarker {
  key: string;
  x: number;
  y: number;
  color: string;
}

/** Hover target: the nearest one to the pointer shows its tooltip, a guide line and dots. */
export interface XYHover {
  x: number;
  title: string;
  rows: TooltipRow[];
  dots: { key: string; y: number; color: string }[];
}

export interface XYChartProps {
  /** Accessible name. */
  title: string;
  lines: XYLine[];
  markers?: XYMarker[];
  hovers: XYHover[];
  /** Candidate x labels, thinned to fit the width. */
  xTicks: { x: number; label: string }[];
  xDomain: [number, number];
  /** Money ticks (cents), ascending; the first and last set the y range. */
  yTicks: number[];
  /** Logarithmic y axis: ticks, line points, markers and hover dots must then all be positive. */
  yLog?: boolean;
  legend?: LegendItem[];
}

const LABEL_GAP = 72;

/**
 * The engine behind the line, multi-line, dot and balance charts: money y axis, thinned x labels, lines, markers, a
 * hover tooltip and a legend. Drawn at the real width, so text stays readable on a phone. Props are plain data, so
 * server components can render it.
 */
export function XYChart({ title, lines, markers = [], hovers, xTicks, xDomain, yTicks, yLog, legend }: XYChartProps) {
  const gradient = useId();
  const wrapper = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    const observer = new ResizeObserver(
      ([entry]) => entry && setWidth(Math.max(280, Math.round(entry.contentRect.width))),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const pad = CHART_PAD;
  const innerW = width - pad.left - pad.right;
  const bottom = CHART_HEIGHT - pad.bottom;
  const x = scaleLinear(xDomain, [pad.left, width - pad.right]);
  const y = (yLog ? scaleLog : scaleLinear)([yTicks[0], yTicks.at(-1)!], [bottom, pad.top]);
  const tickLabels = moneyTicks(yTicks);
  const sortedTicks = [...xTicks].sort((a, b) => a.x - b.x);
  const shownTicks = labelIndices(sortedTicks.map((t) => x(t.x)), LABEL_GAP).map((i) => sortedTicks[i]);
  const path = (points: { x: number; y: number }[]) =>
    points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join("");
  const hovered = hover === null ? null : hovers[hover];

  function move(event: React.PointerEvent<SVGRectElement>) {
    if (hovers.length === 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    const px = pad.left + ((event.clientX - box.left) / box.width) * innerW;
    let best = 0;
    hovers.forEach((h, i) => {
      if (Math.abs(x(h.x) - px) < Math.abs(x(hovers[best].x) - px)) best = i;
    });
    setHover(best);
  }

  return (
    <figure ref={wrapper} className="relative space-y-2">
      <svg
        viewBox={`0 0 ${width} ${CHART_HEIGHT}`}
        width={width}
        height={CHART_HEIGHT}
        className="block w-full max-w-full touch-pan-y select-none"
        role="img"
        aria-label={title}
      >
        <defs>
          {lines
            .filter((line) => line.area)
            .map((line) => (
              <linearGradient key={line.key} id={`${gradient}-${line.key}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={line.color} stopOpacity={0.25} />
                <stop offset="100%" stopColor={line.color} stopOpacity={0} />
              </linearGradient>
            ))}
        </defs>
        {yTicks.map((tick, i) => (
          <g key={tick}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={y(tick)}
              y2={y(tick)}
              className={tick === 0 ? "stroke-foreground/40" : "stroke-border"}
              strokeDasharray={tick === 0 ? undefined : "3 3"}
            />
            <text x={pad.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className={AXIS_TEXT}>
              {tickLabels[i]}
            </text>
          </g>
        ))}
        {shownTicks.map((tick) => {
          // Labels near the right edge end at their x, so they aren't cut off.
          const end = x(tick.x) > width - pad.right - LABEL_GAP / 2;
          return (
            <text key={tick.x} x={x(tick.x)} y={CHART_HEIGHT - 8} textAnchor={end ? "end" : "middle"} className={AXIS_TEXT}>
              {tick.label}
            </text>
          );
        })}
        {lines.map((line) =>
          line.points.length === 0 ? null : (
            <g key={line.key}>
              {line.area && (
                <path
                  d={`${path(line.points)}L${x(line.points.at(-1)!.x).toFixed(1)},${bottom}L${x(line.points[0].x).toFixed(1)},${bottom}Z`}
                  fill={`url(#${gradient}-${line.key})`}
                />
              )}
              {!line.noLine && (
                <path
                  d={path(line.points)}
                  fill="none"
                  stroke={line.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeDasharray={line.dashed ? "6 4" : undefined}
                />
              )}
              {line.dots &&
                line.points.map((p, i) => (
                  <circle key={i} cx={x(p.x)} cy={y(p.y)} r={3.5} fill={line.color} className="stroke-background" strokeWidth={1.5} />
                ))}
            </g>
          ),
        )}
        {hovered && (
          <line
            x1={x(hovered.x)}
            x2={x(hovered.x)}
            y1={pad.top}
            y2={bottom}
            className="stroke-muted-foreground"
            strokeDasharray="2 3"
          />
        )}
        {markers.map((marker) => (
          <circle
            key={marker.key}
            cx={x(marker.x)}
            cy={y(marker.y)}
            r={5}
            fill={marker.color}
            className="stroke-background"
            strokeWidth={2}
          />
        ))}
        {hovered?.dots.map((dot) => (
          <circle key={dot.key} cx={x(hovered.x)} cy={y(dot.y)} r={4.5} fill={dot.color} className="stroke-background" strokeWidth={1.5} />
        ))}
        <rect
          x={pad.left}
          y={pad.top}
          width={innerW}
          height={bottom - pad.top}
          fill="transparent"
          onPointerMove={move}
          onPointerDown={move}
          onPointerLeave={() => setHover(null)}
        />
      </svg>
      {hovered && (
        <ChartTooltip
          title={hovered.title}
          rows={hovered.rows}
          style={
            x(hovered.x) > width / 2
              ? { right: `${((width - x(hovered.x) + 12) / width) * 100}%` }
              : { left: `${((x(hovered.x) + 12) / width) * 100}%` }
          }
        />
      )}
      {legend && legend.length > 0 && (
        <figcaption>
          <ChartLegend items={legend} />
        </figcaption>
      )}
    </figure>
  );
}
