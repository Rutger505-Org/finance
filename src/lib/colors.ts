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
