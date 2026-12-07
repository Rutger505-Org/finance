/** The one categorical palette for every chart series, slice and legend swatch: distinct hues, in order. */
export const PALETTE = [
  "#2563eb",
  "#16a34a",
  "#f59e0b",
  "#dc2626",
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#65a30d",
  "#ea580c",
  "#4f46e5",
  "#0d9488",
  "#a16207",
];

/** Neutral for a muted comparison series (e.g. the previous termijn). */
export const MUTED_COLOR = "#94a3b8";

/** Lighter neutral for a second, older comparison series (e.g. two termijnen back). */
export const FAINT_COLOR = "#cbd5e1";

/** Checkpoint dots: first one, matching the expected balance, off. */
export const CHECKPOINT_COLORS = { first: "#64748b", match: "#059669", off: "#f59e0b" } as const;

/** The `index`th palette color, cycling. */
export const paletteColor = (index: number): string => PALETTE[((index % PALETTE.length) + PALETTE.length) % PALETTE.length];

/**
 * A palette color per key, in order, so things shown together never share a color: `fixed` keys keep theirs, the
 * others get the next palette colors not taken by a fixed one (cycling once the palette runs out).
 */
export function assignColors(keys: string[], fixed: ReadonlyMap<string, string> = new Map()): Map<string, string> {
  const taken = new Set(fixed.values());
  const free = PALETTE.filter((color) => !taken.has(color));
  const pool = free.length > 0 ? free : PALETTE;
  const result = new Map<string, string>();
  let next = 0;
  for (const key of keys) {
    if (result.has(key)) continue;
    result.set(key, fixed.get(key) ?? pool[next++ % pool.length]);
  }
  return result;
}

/**
 * Heat tint per level (0 = none), only for the Uitjes agenda: light to vivid green. Translucent so the text stays
 * readable; capped lower in dark mode, where a bright fill would drown the light text.
 */
export const HEAT_CLASSES = [
  "",
  "bg-green-400/20",
  "bg-green-400/40",
  "bg-green-500/60 dark:bg-green-500/45",
  "bg-green-500/85 dark:bg-green-500/60",
];
