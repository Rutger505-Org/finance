import { OTHER_OUTINGS } from "./finance/outing-trend";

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
 * The `index`th color past the palette, for when more things show together than it has colors: golden-angle hue
 * steps (never the same twice), alternating lightness so neighbours differ more.
 */
export const extraColor = (index: number): string =>
  `hsl(${((index * 137.508 + 15) % 360).toFixed(1)} 65% ${index % 2 === 0 ? 42 : 56}%)`;

/**
 * A distinct color per key, in order, so things shown together never share a color: `fixed` keys keep theirs, the
 * others get the next palette colors not taken by a fixed one, then `extraColor`s once the palette runs out.
 */
export function assignColors(keys: string[], fixed: ReadonlyMap<string, string> = new Map()): Map<string, string> {
  const taken = new Set(fixed.values());
  const pool = PALETTE.filter((color) => !taken.has(color));
  const result = new Map<string, string>();
  let next = 0;
  for (const key of keys) {
    if (result.has(key)) continue;
    const own = fixed.get(key);
    if (own !== undefined) {
      result.set(key, own);
      continue;
    }
    result.set(key, next < pool.length ? pool[next] : extraColor(next - pool.length));
    next++;
  }
  return result;
}

/** Color key of an outing-trend line (`outingSpendingGroups` name), shared by Uitgaven and Uitjes. */
export const outingLineColorKey = (name: string): string => (name === OTHER_OUTINGS ? "overige-uitjes" : `uitje-${name}`);

/**
 * Color key of an outing pie slice (`OutingBucket`): its line's key when it's the only one of its name in the pie, so
 * both charts match; else its own per id.
 */
export const outingSliceColorKey = (outing: { id: number; name: string; known: boolean; sharedName: boolean }): string =>
  outing.known && !outing.sharedName ? outingLineColorKey(outing.name) : `uitje-id-${outing.id}`;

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
