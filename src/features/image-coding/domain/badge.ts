/**
 * The badge: one 16×16 palette-index bitmap that every one of the five stages
 * compresses, forges, prints or budgets. Sharing one source asset is what makes
 * the five stages a single story instead of five unrelated puzzles.
 *
 * Cells hold palette indices: 0 = paper, 1..8 = SOURCE_COLORS[i-1].
 */

import { bitmaskToBase64, type BitMask } from "./bits.ts";
import { cellLuminance, PAPER_CELL } from "./palette.ts";

export const BADGE_SIZE = 16;
export const BADGE_CELLS = BADGE_SIZE * BADGE_SIZE;

export type BadgeImage = {
  width: typeof BADGE_SIZE;
  height: typeof BADGE_SIZE;
  /** Row-major palette indices, length = BADGE_CELLS. */
  cells: Uint8Array;
};

/** A badge plus the identity the UI and the judge report. */
export type BadgeEntry = {
  id: string;
  label: string;
  badge: BadgeImage;
};

export function makeBadge(): BadgeImage {
  return { width: BADGE_SIZE, height: BADGE_SIZE, cells: new Uint8Array(BADGE_CELLS) };
}

export function cloneBadge(badge: BadgeImage): BadgeImage {
  return { width: badge.width, height: badge.height, cells: badge.cells.slice() };
}

export function badgeFromCells(cells: ArrayLike<number>): BadgeImage {
  const badge = makeBadge();
  for (let i = 0; i < BADGE_CELLS && i < cells.length; i += 1) {
    badge.cells[i] = cells[i] & 0xff;
  }
  return badge;
}

export function getCell(badge: BadgeImage, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= badge.width || y >= badge.height) return PAPER_CELL;
  return badge.cells[y * badge.width + x];
}

export function setCell(badge: BadgeImage, x: number, y: number, value: number): void {
  if (x < 0 || y < 0 || x >= badge.width || y >= badge.height) return;
  badge.cells[y * badge.width + x] = value;
}

/** Fills [x0,x1) × [y0,y1) clipped to the badge. */
export function fillRect(
  badge: BadgeImage,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  value: number,
): void {
  const xa = Math.max(0, Math.min(badge.width, x0));
  const xb = Math.max(0, Math.min(badge.width, x1));
  const ya = Math.max(0, Math.min(badge.height, y0));
  const yb = Math.max(0, Math.min(badge.height, y1));
  for (let y = ya; y < yb; y += 1) {
    for (let x = xa; x < xb; x += 1) badge.cells[y * badge.width + x] = value;
  }
}

/** Axis-aligned ellipse via the integer midpoint test — rounded ink blots. */
export function fillEllipse(
  badge: BadgeImage,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  value: number,
): void {
  if (rx <= 0 || ry <= 0) return;
  for (let y = Math.max(0, cy - ry); y <= Math.min(badge.height - 1, cy + ry); y += 1) {
    for (let x = Math.max(0, cx - rx); x <= Math.min(badge.width - 1, cx + rx); x += 1) {
      const dx = (x - cx) * ry;
      const dy = (y - cy) * rx;
      if (dx * dx + dy * dy <= rx * rx * ry * ry) badge.cells[y * badge.width + x] = value;
    }
  }
}

/** Pixel-exact identity string: two badges are the same artwork iff keys match. */
export function badgeSignature(badge: BadgeImage): string {
  return badge.cells.join(",");
}

/** Palette index of 素白 — the only ink that always prints as paper. */
export const ERASED_INK = 8;

/**
 * Identity *after the best possible print*: ivory is folded to paper because no
 * loadout can ever keep it. Two cards with the same key are indistinguishable in
 * every print, so they must never both ship (stage 3 and 4 would be unsolvable).
 */
export function badgePrintableKey(badge: BadgeImage): string {
  const cells: string[] = [];
  for (const cell of badge.cells) {
    cells.push(String(cell === ERASED_INK ? PAPER_CELL : cell));
  }
  return cells.join(",");
}

/** Ink mask: anything that is not paper is ink. Stages 1 and 2 signal this. */
export function badgeToMask(badge: BadgeImage): BitMask {
  const cells = new Uint8Array(BADGE_CELLS);
  for (let i = 0; i < BADGE_CELLS; i += 1) cells[i] = badge.cells[i] === PAPER_CELL ? 0 : 1;
  return { width: BADGE_SIZE, height: BADGE_SIZE, cells };
}

/** Per-cell brightness 0..255 — the stage-5 signal's raw material. */
export function badgeLuminance(badge: BadgeImage): Uint8Array {
  const luminance = new Uint8Array(BADGE_CELLS);
  for (let i = 0; i < BADGE_CELLS; i += 1) luminance[i] = cellLuminance(badge.cells[i]);
  return luminance;
}

/** Rebuilds a badge from its packed ink mask plus a single fill colour. */
export function badgeFromMask(mask: BitMask, ink: number): BadgeImage {
  const badge = makeBadge();
  for (let y = 0; y < BADGE_SIZE; y += 1) {
    for (let x = 0; x < BADGE_SIZE; x += 1) {
      badge.cells[y * BADGE_SIZE + x] = mask.cells[y * mask.width + x] ? ink : PAPER_CELL;
    }
  }
  return badge;
}

export function badgeMaskBase64(badge: BadgeImage): string {
  return bitmaskToBase64(badgeToMask(badge));
}
