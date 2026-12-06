/** Default chart palette: distinct hues. */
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

/** PALETTE without the greens, for slices next to the green outings. */
export const NON_GREENS = PALETTE.filter(
  (color) => !["#16a34a", "#65a30d", "#0d9488"].includes(color),
);

/**
 * `count` greens from light to vivid: hue from yellowish to pure green, lightness down and saturation up in even
 * steps, so neighbors differ. The light end stays visible on white, the vivid end on a dark background.
 */
export function greenScale(count: number): string[] {
  if (count <= 0) return [];
  return Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 1 : i / (count - 1);
    const hue = Math.round(95 + t * 47);
    const saturation = Math.round(55 + t * 25);
    const lightness = Math.round(72 - t * 34);
    return `hsl(${hue} ${saturation}% ${lightness}%)`;
  });
}

/** Default green palette, light to vivid. */
export const GREENS = greenScale(6);
