/**
 * Territory map: which patch of the palette plane each loaded cartridge owns.
 *
 * Every source ink belongs to the territory of its nearest loaded toner (or to
 * paper). Two inks in the same territory print identically — the printer has no
 * way to tell them apart, so any card that differs only there arrives equal.
 * The UI shades the plane with `territoryGrid` and lights up `mergedColorPairs`
 * so the failure is visible before the judge reports it.
 */

import { PAPER, SOURCE_COLORS, sourcePoint, tonerPoint, TONER_COUNT, TO_PAPER } from "./palette.ts";
import { planeDist2 } from "./plane.ts";
import { nnTable, type MappingTable } from "./quantize.ts";

/** One patch of the plane: a toner and the source inks it prints. */
export type Territory = { toner: number; colorIndices: number[] };

/** A pair of source inks that the current table folds together. */
export type MergedColorPair = { aIndex: number; bIndex: number; toner: number };

/**
 * Groups the eight source inks by their print target. `table` may be supplied
 * for stage 4 (a hand-written mapping); otherwise the printer's nearest-toner
 * rule for `loadout` decides.
 */
export function territories(
  loadout: readonly number[],
  table: MappingTable = nnTable(loadout),
): Territory[] {
  const groups = new Map<number, number[]>();
  for (let i = 0; i < SOURCE_COLORS.length; i += 1) {
    const target = table[i] ?? TO_PAPER;
    const bucket = groups.get(target) ?? [];
    bucket.push(i + 1);
    groups.set(target, bucket);
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left - right)
    .map(([toner, colorIndices]) => ({ toner, colorIndices }));
}

/** All source-ink pairs that share a territory, plus which one they share. */
export function mergedColorPairs(table: MappingTable): MergedColorPair[] {
  const pairs: MergedColorPair[] = [];
  for (let a = 1; a <= SOURCE_COLORS.length; a += 1) {
    for (let b = a + 1; b <= SOURCE_COLORS.length; b += 1) {
      const target = table[a - 1] ?? TO_PAPER;
      if (target === (table[b - 1] ?? TO_PAPER))
        pairs.push({ aIndex: a, bIndex: b, toner: target });
    }
  }
  return pairs;
}

/**
 * Nearest-toner index (0..7) or -1 for paper, sampled on a `size × size` grid
 * of the plane. Cell (x, y) stands for lightness `x * 100 / (size - 1)` and
 * saturation `y * 100 / (size - 1)`.
 */
export function territoryGrid(loadout: readonly number[], size: number): Int8Array {
  const grid = new Int8Array(size * size);
  const cartridges = [...new Set(loadout)].filter(
    (index) => Number.isInteger(index) && index >= 0 && index < TONER_COUNT,
  );
  const step = size > 1 ? 100 / (size - 1) : 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const point = { lightness: x * step, saturation: y * step };
      let best = TO_PAPER;
      let bestDistance = planeDist2(point, PAPER);
      for (const index of cartridges) {
        const distance = planeDist2(point, tonerPoint(index));
        if (distance < bestDistance) {
          bestDistance = distance;
          best = index;
        }
      }
      grid[y * size + x] = best;
    }
  }
  return grid;
}

/** The source inks that a loadout's default table folds together. */
export function mergedPairsForLoadout(loadout: readonly number[]): MergedColorPair[] {
  return mergedColorPairs(nnTable(loadout));
}

/** The inks whose nearest target is paper — printed invisibly. */
export function paperInks(table: MappingTable): number[] {
  const out: number[] = [];
  for (let i = 0; i < SOURCE_COLORS.length; i += 1) {
    if ((table[i] ?? TO_PAPER) === TO_PAPER) out.push(i + 1);
  }
  return out;
}

/** Plane coordinates for a source ink index (1..8) — UI overlay helper. */
export function territoryMarker(index: number): { lightness: number; saturation: number } {
  return sourcePoint(index);
}
