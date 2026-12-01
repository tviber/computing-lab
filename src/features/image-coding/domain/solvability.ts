/**
 * Solvability probes for the lab's five stages.
 *
 * These are pure functions over a gallery, used by tests and by the calibration
 * script — never by the UI, so they can never leak an answer. Their job is to
 * turn "the puzzle exists" into a checked fact (design decision D5): every stage
 * must have at least one solution over the gallery the judge really uses,
 * otherwise the numbers in `palette.ts` are wrong and must be recalibrated.
 */

import { badgeToMask, type BadgeEntry } from "./badge.ts";
import { downsampleMask } from "./downsample.ts";
import { hamming, type BitMask } from "./bits.ts";
import { TONER_COUNT } from "./palette.ts";
import { countOverrides, nnTable, sanitizeTable, usedToners } from "./quantize.ts";
import { judgeGallery } from "./recognize.ts";
import { budgetSignature, maskSignatureAt, signatureKey, tonerSignature } from "./signature.ts";

/** Stage 1: smallest square side whose signals are pairwise different. */
export function minimalPassingSide(entries: readonly BadgeEntry[], maxSide = 16): number | null {
  for (let n = 2; n <= maxSide; n += 1) {
    const report = judgeGallery(entries, (entry) =>
      signatureKey(maskSignatureAt(badgeToMask(entry.badge), n)),
    );
    if (report.identified === report.total) return n;
  }
  return null;
}

/** Stage 1: how many pairs collide at a given side length. */
export function collidingPairsAt(entries: readonly BadgeEntry[], n: number): number {
  const report = judgeGallery(entries, (entry) =>
    signatureKey(maskSignatureAt(badgeToMask(entry.badge), n)),
  );
  return report.total - report.identified;
}

/** Stage 3: does this loadout keep every card distinguishable? */
export function loadoutPasses(entries: readonly BadgeEntry[], toners: readonly number[]): boolean {
  const table = nnTable(toners);
  if (usedToners(table).length > toners.length) return false;
  const report = judgeGallery(entries, (entry) => signatureKey(tonerSignature(entry.badge, table)));
  return report.identified === report.total;
}

function subsetsOfSize(size: number): number[][] {
  const out: number[][] = [];
  const pick = (start: number, chosen: number[]) => {
    if (chosen.length === size) {
      out.push([...chosen]);
      return;
    }
    for (let i = start; i < TONER_COUNT; i += 1) {
      chosen.push(i);
      pick(i + 1, chosen);
      chosen.pop();
    }
  };
  pick(0, []);
  return out;
}

/** Stage 3: a passing loadout with no more than `slots` cartridges. */
export function passingLoadout(entries: readonly BadgeEntry[], slots = 4): number[] | null {
  for (let size = 1; size <= slots; size += 1) {
    for (const toners of subsetsOfSize(size)) {
      if (loadoutPasses(entries, toners)) return toners;
    }
  }
  return null;
}

/** Stage 3: some loadout of at most `slots` cartridges fails. */
export function failingLoadout(entries: readonly BadgeEntry[], slots = 4): number[] | null {
  for (let size = 1; size <= slots; size += 1) {
    for (const toners of subsetsOfSize(size)) {
      if (!loadoutPasses(entries, toners)) return toners;
    }
  }
  return null;
}

export function hasPassingLoadout(entries: readonly BadgeEntry[], slots = 4): boolean {
  return passingLoadout(entries, slots) !== null;
}

/** True when the table's signals keep every card distinguishable. */
export function tablePasses(entries: readonly BadgeEntry[], table: readonly number[]): boolean {
  const report = judgeGallery(entries, (entry) => signatureKey(tonerSignature(entry.badge, table)));
  return report.identified === report.total;
}

/**
 * Stage 4: the fewest table edits (from the loadout's default table) that make
 * every card distinguishable, capped at `maxOverrides`. Returns null when no
 * edit budget up to that size works.
 */
export function minimalOverrides(
  entries: readonly BadgeEntry[],
  loadout: readonly number[],
  maxOverrides = 4,
): number | null {
  const table = passingTable(entries, loadout, maxOverrides);
  if (!table) return null;
  return countOverrides(table, nnTable(loadout));
}

/** Stage 4: an override-honest table that passes, for tests and calibration. */
export function passingTable(
  entries: readonly BadgeEntry[],
  loadout: readonly number[],
  maxOverrides = 4,
): number[] | null {
  const base = nnTable(loadout);
  const targets = [...new Set([...loadout, -1])].sort((left, right) => left - right);
  if (tablePasses(entries, base)) return base;
  for (let size = 1; size <= Math.min(maxOverrides, base.length); size += 1) {
    const positions: number[][] = [];
    const collect = (start: number, chosen: number[]) => {
      if (chosen.length === size) {
        positions.push([...chosen]);
        return;
      }
      for (let i = start; i < base.length; i += 1) {
        chosen.push(i);
        collect(i + 1, chosen);
        chosen.pop();
      }
    };
    collect(0, []);
    for (const position of positions) {
      const combos = targets.length ** size;
      for (let combo = 0; combo < combos; combo += 1) {
        const table = [...base];
        let rest = combo;
        for (const slot of position) {
          table[slot] = targets[rest % targets.length];
          rest = Math.floor(rest / targets.length);
        }
        if (tablePasses(entries, table)) return table;
      }
    }
  }
  return null;
}

export type Transfer = { width: number; height: number; bits: 1 | 2 | 3 };

/** Stage 5: does this width/height/depth keep every card distinguishable? */
export function transferPasses(entries: readonly BadgeEntry[], transfer: Transfer): boolean {
  const report = judgeGallery(entries, (entry) =>
    signatureKey(budgetSignature(entry.badge, transfer.width, transfer.height, transfer.bits)),
  );
  return report.identified === report.total;
}

/** Stage 5: every legal transfer that fits the bit budget, cheapest first. */
export function legalTransfers(limit = 256): Transfer[] {
  const out: Transfer[] = [];
  for (let width = 2; width <= 16; width += 1) {
    for (let height = 2; height <= 16; height += 1) {
      for (const bits of [1, 2, 3] as const) {
        if (width * height * bits <= limit) out.push({ width, height, bits });
      }
    }
  }
  return out.sort(
    (left, right) =>
      left.width * left.height * left.bits - right.width * right.height * right.bits ||
      left.width - right.width ||
      left.height - right.height ||
      left.bits - right.bits,
  );
}

/** Stage 5: a passing transfer inside the budget, or null. */
export function passingTransfer(entries: readonly BadgeEntry[], limit = 256): Transfer | null {
  for (const transfer of legalTransfers(limit)) {
    if (transferPasses(entries, transfer)) return transfer;
  }
  return null;
}

/**
 * Stage 2: cells to flip so the 8×8 code is unchanged while the artwork moves
 * at least `required` cells away from the official one.
 */
export function forgePlan(official: BitMask, required = 8): { x: number; y: number }[] {
  const target = downsampleMask(official, 8, 8);
  const board = { width: official.width, height: official.height, cells: official.cells.slice() };
  const plan: { x: number; y: number }[] = [];
  for (let y = 0; y < board.height && plan.length < required; y += 1) {
    for (let x = 0; x < board.width && plan.length < required; x += 1) {
      const index = y * board.width + x;
      board.cells[index] = board.cells[index] ? 0 : 1;
      const reduced = downsampleMask(board, 8, 8);
      if (hamming(reduced, target) === 0) {
        plan.push({ x, y });
      } else {
        board.cells[index] = board.cells[index] ? 0 : 1;
      }
    }
  }
  return plan;
}

/** Stage 2: `required` flips exist at all. */
export function hasPassingForge(official: BitMask, required = 8): boolean {
  return forgePlan(official, required).length >= required;
}

/** Stage 4 default-table honesty: a table only using loaded cartridges. */
export function isWithinLoadout(table: readonly number[], loadout: readonly number[]): boolean {
  return sanitizeTable([...table], loadout) !== null;
}
