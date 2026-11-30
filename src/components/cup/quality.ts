/** In-game ninja grades (official `rzzxd`), highest first. */
export const QUALITIES = ['S', 'A', 'B', 'C'] as const;
export type Quality = typeof QUALITIES[number];

export const isQuality = (value?: string): value is Quality => QUALITIES.includes(value as Quality);
const rank = (quality?: string) => isQuality(quality) ? QUALITIES.indexOf(quality) : QUALITIES.length;

/**
 * Highest grade first. The sort is stable, so each grade keeps the pool's own order (newest first for the official
 * catalogue); entries without a grade, such as referee-imported names, follow at the end.
 */
export function byQuality<T extends { quality?: string }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => rank(a.quality) - rank(b.quality));
}
