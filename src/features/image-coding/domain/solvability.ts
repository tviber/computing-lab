import { badgeToMask, type BadgeEntry } from "./badge.ts";
import { downsampleMask } from "./downsample.ts";
import { type BitMask } from "./bits.ts";
import { TONER_COUNT } from "./palette.ts";
import { countOverrides, nnTable, sanitizeTable, usedToners } from "./quantize.ts";
import { judgeGallery } from "./recognize.ts";
import { budgetSignature, maskSignatureAt, signatureKey, tonerSignature } from "./signature.ts";

function allUniqueSignatures(
  entries: readonly BadgeEntry[],
  signatureOf: (entry: BadgeEntry) => string,
): boolean {
  const seen = new Set<string>();
  for (let i = 0; i < entries.length; i += 1) {
    const key = signatureOf(entries[i]);
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

export function minimalPassingSide(entries: readonly BadgeEntry[], maxSide = 16): number | null {
  const masks = entries.map((entry) => badgeToMask(entry.badge));
  for (let n = 2; n <= maxSide; n += 1) {
    const seen = new Set<string>();
    let ok = true;
    for (let i = 0; i < masks.length; i += 1) {
      const key = maskSignatureAt(masks[i], n).bits;
      if (seen.has(key)) {
        ok = false;
        break;
      }
      seen.add(key);
    }
    if (ok) return n;
  }
  return null;
}

export function collidingPairsAt(entries: readonly BadgeEntry[], n: number): number {
  const report = judgeGallery(entries, (entry) =>
    signatureKey(maskSignatureAt(badgeToMask(entry.badge), n)),
  );
  return report.total - report.identified;
}

export function loadoutPasses(entries: readonly BadgeEntry[], toners: readonly number[]): boolean {
  const table = nnTable(toners);
  if (usedToners(table).length > toners.length) return false;
  return allUniqueSignatures(entries, (entry) => tonerSignature(entry.badge, table).cells);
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

export function passingLoadout(entries: readonly BadgeEntry[], slots = 4): number[] | null {
  for (let size = 1; size <= slots; size += 1) {
    for (const toners of subsetsOfSize(size)) {
      if (loadoutPasses(entries, toners)) return toners;
    }
  }
  return null;
}

export function hasPassingLoadout(entries: readonly BadgeEntry[], slots = 4): boolean {
  return passingLoadout(entries, slots) !== null;
}

export function tablePasses(entries: readonly BadgeEntry[], table: readonly number[]): boolean {
  return allUniqueSignatures(entries, (entry) => tonerSignature(entry.badge, table).cells);
}

export function minimalOverrides(
  entries: readonly BadgeEntry[],
  loadout: readonly number[],
  maxOverrides = 4,
): number | null {
  const table = passingTable(entries, loadout, maxOverrides);
  if (!table) return null;
  return countOverrides(table, nnTable(loadout));
}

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

export function transferPasses(entries: readonly BadgeEntry[], transfer: Transfer): boolean {
  return allUniqueSignatures(
    entries,
    (entry) => budgetSignature(entry.badge, transfer.width, transfer.height, transfer.bits).levels,
  );
}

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

export function passingTransfer(entries: readonly BadgeEntry[], limit = 256): Transfer | null {
  for (const transfer of legalTransfers(limit)) {
    if (transferPasses(entries, transfer)) return transfer;
  }
  return null;
}

export function forgePlan(official: BitMask, required = 8): { x: number; y: number }[] {
  const target = downsampleMask(official, 8, 8);
  const srcW = official.width;
  const srcH = official.height;
  const board = official.cells.slice();
  // Precompute per-cell ink counts for the 8x8 downsampled grid
  const xBounds = new Int32Array(9);
  for (let cx = 0; cx <= 8; cx += 1) xBounds[cx] = Math.floor((cx * srcW) / 8);
  const yBounds = new Int32Array(9);
  for (let cy = 0; cy <= 8; cy += 1) yBounds[cy] = Math.floor((cy * srcH) / 8);
  const cellOn = new Int32Array(64);
  const cellTotal = new Int32Array(64);
  const colToCx = new Int32Array(srcW);
  const rowToCy = new Int32Array(srcH);
  for (let cx = 0; cx < 8; cx += 1) {
    for (let x = xBounds[cx]; x < xBounds[cx + 1]; x += 1) colToCx[x] = cx;
  }
  for (let cy = 0; cy < 8; cy += 1) {
    for (let y = yBounds[cy]; y < yBounds[cy + 1]; y += 1) rowToCy[y] = cy;
  }
  for (let cy = 0; cy < 8; cy += 1) {
    for (let cx = 0; cx < 8; cx += 1) {
      let on = 0;
      const y0 = yBounds[cy];
      const y1 = yBounds[cy + 1];
      const x0 = xBounds[cx];
      const x1 = xBounds[cx + 1];
      for (let y = y0; y < y1; y += 1) {
        const row = y * srcW;
        for (let x = x0; x < x1; x += 1) {
          if (board[row + x]) on += 1;
        }
      }
      cellOn[cy * 8 + cx] = on;
      cellTotal[cy * 8 + cx] = Math.max(1, (y1 - y0) * (x1 - x0));
    }
  }

  const plan: { x: number; y: number }[] = [];
  for (let y = 0; y < srcH && plan.length < required; y += 1) {
    const cy = rowToCy[y];
    const row = y * srcW;
    for (let x = 0; x < srcW && plan.length < required; x += 1) {
      const idx = row + x;
      const cIdx = cy * 8 + colToCx[x];
      const wasOn = board[idx] !== 0;
      const nextOn = cellOn[cIdx] + (wasOn ? -1 : 1);
      const nextBit = 2 * nextOn >= cellTotal[cIdx] ? 1 : 0;
      if (nextBit === target.cells[cIdx]) {
        board[idx] = wasOn ? 0 : 1;
        cellOn[cIdx] = nextOn;
        plan.push({ x, y });
      }
    }
  }
  return plan;
}

export function hasPassingForge(official: BitMask, required = 8): boolean {
  return forgePlan(official, required).length >= required;
}

export function isWithinLoadout(table: readonly number[], loadout: readonly number[]): boolean {
  return sanitizeTable([...table], loadout) !== null;
}
