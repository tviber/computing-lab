import { PAPER, SOURCE_COLORS, tonerPoint, TONER_COUNT, TO_PAPER } from "./palette.ts";
import { planeDist2 } from "./plane.ts";
import { nnTable, type MappingTable } from "./quantize.ts";

export type Territory = { toner: number; colorIndices: number[] };

export type MergedColorPair = { aIndex: number; bIndex: number; toner: number };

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
