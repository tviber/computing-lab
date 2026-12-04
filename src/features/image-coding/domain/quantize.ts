import { badgeToMask } from "./badge.ts";
import type { BadgeImage } from "./badge.ts";
import { downsampleMask, MAX_SIDE, MIN_SIDE } from "./downsample.ts";
import {
  PAPER,
  SOURCE_COLORS,
  SOURCE_COLOR_COUNT,
  TONER_COUNT,
  TONER_RACK,
  TO_PAPER,
} from "./palette.ts";
import { planeDist2 } from "./plane.ts";

export type MappingTable = readonly number[];

export function nnTable(loaded: readonly number[]): number[] {
  const cartridges = [...new Set(loaded)]
    .filter((index) => Number.isInteger(index) && index >= 0 && index < TONER_COUNT)
    .sort((left, right) => left - right);
  return SOURCE_COLORS.map((source) => {
    let best = TO_PAPER;
    let bestDistance = planeDist2(source, PAPER);
    for (const index of cartridges) {
      const distance = planeDist2(source, TONER_RACK[index]);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    return best;
  });
}

export function quantizeBadge(badge: BadgeImage, table: MappingTable): BadgeImage {
  const cells = new Uint8Array(badge.cells.length);
  for (let i = 0; i < badge.cells.length; i += 1) {
    const source = badge.cells[i];
    if (source === 0) continue;
    const target = table[source - 1] ?? TO_PAPER;
    cells[i] = target === TO_PAPER ? 0 : target + 1;
  }
  return { width: badge.width, height: badge.height, cells };
}

export function usedToners(table: MappingTable): number[] {
  return [...new Set(table.filter((value) => value >= 0))].sort((left, right) => left - right);
}

export function countOverrides(table: MappingTable, reference: MappingTable): number {
  let differing = 0;
  for (let i = 0; i < SOURCE_COLOR_COUNT; i += 1) {
    if (table[i] !== reference[i]) differing += 1;
  }
  return differing;
}

export function sanitizeSubset(raw: unknown): number[] | null {
  if (!Array.isArray(raw)) return null;
  const out: number[] = [];
  for (const value of raw) {
    if (typeof value !== "number" || !Number.isInteger(value)) return null;
    if (value < 0 || value >= TONER_COUNT) return null;
    if (!out.includes(value)) out.push(value);
  }
  out.sort((left, right) => left - right);
  return out;
}

export function sanitizeTable(raw: unknown, allowed?: readonly number[]): number[] | null {
  if (!Array.isArray(raw) || raw.length !== SOURCE_COLOR_COUNT) return null;
  const permitted = allowed ? new Set(allowed) : null;
  const out: number[] = [];
  for (const value of raw) {
    if (typeof value !== "number" || !Number.isInteger(value)) return null;
    if (value < TO_PAPER || value >= TONER_COUNT) return null;
    if (permitted && value !== TO_PAPER && !permitted.has(value)) return null;
    out.push(value);
  }
  return out;
}

export function sanitizeBits(raw: unknown): 1 | 2 | 3 | null {
  return raw === 1 || raw === 2 || raw === 3 ? raw : null;
}

export function sanitizeSide(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isInteger(raw)) return null;
  if (raw < MIN_SIDE || raw > MAX_SIDE) return null;
  return raw;
}

export type Transfer = { width: number; height: number; bits: 1 | 2 | 3 };

export function sanitizeTransfer(width: unknown, height: unknown, bits: unknown): Transfer | null {
  const w = sanitizeSide(width);
  const h = sanitizeSide(height);
  const depth = sanitizeBits(bits);
  if (w === null || h === null || depth === null) return null;
  return { width: w, height: h, bits: depth };
}

export function printedMask(badge: BadgeImage): Uint8Array {
  return badgeToMask(badge).cells;
}

export function maskFingerprint(badge: BadgeImage): Uint8Array {
  return downsampleMask(badgeToMask(badge), 8, 8).cells;
}
