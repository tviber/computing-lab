/**
 * Printing rules for the image-coding lab.
 *
 * A *mapping table* assigns every source ink (badge cell 1..8) to either a
 * loaded toner cartridge (index into TONER_RACK) or paper white (`TO_PAPER`).
 * The printer's built-in rule is "nearest loaded toner on the palette plane,
 * paper always available" — a fixed, recomputable rule; stages 3 and 4 judge
 * the print, never the intent behind it.
 */

import { badgeToMask } from "./badge.ts";
import type { BadgeImage } from "./badge.ts";
import { downsampleMask, clampSide, MAX_SIDE, MIN_SIDE } from "./downsample.ts";
import {
  PAPER,
  SOURCE_COLORS,
  SOURCE_COLOR_COUNT,
  TONER_COUNT,
  TONER_RACK,
  TO_PAPER,
} from "./palette.ts";
import { planeDist2 } from "./plane.ts";

export { SOURCE_COLOR_COUNT, TONER_COUNT, TO_PAPER };

/** One entry per source ink: a toner index (0..7) or `TO_PAPER`. */
export type MappingTable = readonly number[];

/**
 * The printer's default mapping for a loadout: each source ink goes to its
 * nearest loaded toner, or to paper when paper is strictly nearer. Ties fall
 * to the smaller toner index because the scan is ascending and uses `<`.
 */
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

/**
 * Prints a badge through a mapping table: paper stays paper, every other cell
 * becomes `table[source - 1] + 1` (so 0 = paper, 1..8 = toner).
 */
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

/** Distinct toner indices a table actually uses (paper excluded). */
export function usedToners(table: MappingTable): number[] {
  return [...new Set(table.filter((value) => value >= 0))].sort((left, right) => left - right);
}

/** How many entries differ from a reference table (the default mapping). */
export function countOverrides(table: MappingTable, reference: MappingTable): number {
  let differing = 0;
  for (let i = 0; i < SOURCE_COLOR_COUNT; i += 1) {
    if (table[i] !== reference[i]) differing += 1;
  }
  return differing;
}

/** Source inks that a table folds onto the same target (paper included). */
export function mergeGroups(table: MappingTable): Map<number, number[]> {
  const groups = new Map<number, number[]>();
  for (let i = 0; i < SOURCE_COLOR_COUNT; i += 1) {
    const target = table[i] ?? TO_PAPER;
    const bucket = groups.get(target) ?? [];
    bucket.push(i + 1);
    groups.set(target, bucket);
  }
  return groups;
}

/** True when the table only uses toners the printer can actually reach. */
export function tableWithinLoadout(table: MappingTable, loadout: readonly number[]): boolean {
  const allowed = new Set(loadout);
  return table.every((value) => value === TO_PAPER || allowed.has(value));
}

/** Integers inside the rack, deduplicated, ascending. Null when malformed. */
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

/**
 * Exactly one entry per source ink, each a valid toner index or `TO_PAPER`.
 * When `allowed` is given, any other cartridge is rejected as not loaded.
 */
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

/**
 * Stage 1 submission: a square side in 2..16 — integers only, never rounded.
 *
 * `clampSide` rounds because it sanitises drafts the UI already keeps integral;
 * a *submission* that says 2.5 is malformed and must be rejected (400), not
 * silently turned into 3, otherwise the client could steer the judge into a
 * grid nobody chose.
 */
export function sanitizeSide(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isInteger(raw)) return null;
  if (raw < MIN_SIDE || raw > MAX_SIDE) return null;
  return raw;
}

export type Transfer = { width: number; height: number; bits: 1 | 2 | 3 };

/** Stage 5: width/height in 2..16 plus a colour depth of 1, 2 or 3 bits. */
export function sanitizeTransfer(width: unknown, height: unknown, bits: unknown): Transfer | null {
  const w = sanitizeSide(width);
  const h = sanitizeSide(height);
  const depth = sanitizeBits(bits);
  if (w === null || h === null || depth === null) return null;
  return { width: w, height: h, bits: depth };
}

/** Ink cells of a printed badge (used by the UI tile wall). */
export function printedMask(badge: BadgeImage): Uint8Array {
  return badgeToMask(badge).cells;
}

/** Convenience: the ink mask's 8×8 majority reduction, tone space agnostic. */
export function maskFingerprint(badge: BadgeImage): Uint8Array {
  return downsampleMask(badgeToMask(badge), 8, 8).cells;
}
