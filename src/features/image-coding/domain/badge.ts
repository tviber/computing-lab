import { bitmaskToBase64, type BitMask } from "./bits.ts";
import { cellLuminance, PAPER_CELL } from "./palette.ts";

const BADGE_SIZE = 16;
const BADGE_CELLS = BADGE_SIZE * BADGE_SIZE;

export type BadgeImage = {
  width: typeof BADGE_SIZE;
  height: typeof BADGE_SIZE;

  cells: Uint8Array;
};

export type BadgeEntry = {
  id: string;
  label: string;
  badge: BadgeImage;
};

export function makeBadge(): BadgeImage {
  return { width: BADGE_SIZE, height: BADGE_SIZE, cells: new Uint8Array(BADGE_CELLS) };
}

export function getCell(badge: BadgeImage, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= badge.width || y >= badge.height) return PAPER_CELL;
  return badge.cells[y * badge.width + x];
}

export function setCell(badge: BadgeImage, x: number, y: number, value: number): void {
  if (x < 0 || y < 0 || x >= badge.width || y >= badge.height) return;
  badge.cells[y * badge.width + x] = value;
}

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

export function badgeSignature(badge: BadgeImage): string {
  return badge.cells.join(",");
}

const ERASED_INK = 8;

export function badgePrintableKey(badge: BadgeImage): string {
  const cells: string[] = [];
  for (const cell of badge.cells) {
    cells.push(String(cell === ERASED_INK ? PAPER_CELL : cell));
  }
  return cells.join(",");
}

export function badgeToMask(badge: BadgeImage): BitMask {
  const cells = new Uint8Array(BADGE_CELLS);
  for (let i = 0; i < BADGE_CELLS; i += 1) cells[i] = badge.cells[i] === PAPER_CELL ? 0 : 1;
  return { width: BADGE_SIZE, height: BADGE_SIZE, cells };
}

export function badgeLuminance(badge: BadgeImage): Uint8Array {
  const luminance = new Uint8Array(BADGE_CELLS);
  for (let i = 0; i < BADGE_CELLS; i += 1) luminance[i] = cellLuminance(badge.cells[i]);
  return luminance;
}

export function badgeMaskBase64(badge: BadgeImage): string {
  return bitmaskToBase64(badgeToMask(badge));
}
