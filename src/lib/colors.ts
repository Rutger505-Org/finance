/** The one categorical palette for every chart series, slice and legend swatch: distinct hues, in order. */
export const PALETTE = [
  "#60a5fa",
  "#4ade80",
  "#fbbf24",
  "#f87171",
  "#a78bfa",
  "#22d3ee",
  "#f472b6",
  "#a3e635",
  "#fb923c",
  "#818cf8",
  "#2dd4bf",
  "#facc15",
];

/** Neutral for a muted comparison series (e.g. the previous termijn). */
export const MUTED_COLOR = "#94a3b8";

/** Dimmer neutral for a second, older comparison series (e.g. two termijnen back). */
export const FAINT_COLOR = "#475569";

/** Checkpoint dots: first one, matching the expected balance, off. */
export const CHECKPOINT_COLORS = { first: "#94a3b8", match: "#34d399", off: "#fbbf24" } as const;

/** The `index`th palette color, cycling. */
export const paletteColor = (index: number): string => PALETTE[((index % PALETTE.length) + PALETTE.length) % PALETTE.length];

/**
 * The `index`th color past the palette, for when more things show together than it has colors: golden-angle hue
 * steps (never the same twice), alternating lightness so neighbours differ more.
 */
export const extraColor = (index: number): string =>
  `hsl(${((index * 137.508 + 15) % 360).toFixed(1)} 65% ${index % 2 === 0 ? 58 : 70}%)`;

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

/** Color key of a recurring outing name (`outingNights` series, its table row), shared by Uitgaven and Uitjes. */
export const outingLineColorKey = (name: string): string => `uitje-${name}`;

/**
 * Color key of an outing pie slice (`OutingBucket`): its line's key when it's the only one of its name in the pie, so
 * both charts match; else its own per id.
 */
export const outingSliceColorKey = (outing: { id: number; name: string; known: boolean; sharedName: boolean }): string =>
  outing.known && !outing.sharedName ? outingLineColorKey(outing.name) : `uitje-id-${outing.id}`;

/**
 * Heat tint per level (0 = none), only for the Uitjes agenda: faint to vivid green. Translucent and capped so the
 * light text stays readable on the dark background.
 */
export const HEAT_CLASSES = [
  "",
  "bg-green-400/20",
  "bg-green-400/40",
  "bg-green-500/45",
  "bg-green-500/60",
];

/** One color per pot, by id order, so a pot looks the same on every page whatever else is shown. */
export function potColors(pots: { id: number }[]): Map<number, string> {
  const ids = [...new Set(pots.map((pot) => pot.id))].sort((a, b) => a - b);
  const colors = assignColors(ids.map(String));
  return new Map(ids.map((id) => [id, colors.get(String(id))!]));
}
