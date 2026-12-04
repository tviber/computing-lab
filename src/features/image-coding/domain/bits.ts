export type BitMask = {
  width: number;
  height: number;

  cells: Uint8Array;
};

export const BADGE_SIDE = 16;

export type DiffBounds = { x0: number; y0: number; x1: number; y1: number; pixels: number };

export function makeMask(width: number, height: number): BitMask {
  return { width, height, cells: new Uint8Array(width * height) };
}

export function cloneMask(mask: BitMask): BitMask {
  return { width: mask.width, height: mask.height, cells: mask.cells.slice() };
}

export function getBit(mask: BitMask, x: number, y: number): 0 | 1 {
  if (x < 0 || y < 0 || x >= mask.width || y >= mask.height) return 0;
  return mask.cells[y * mask.width + x] ? 1 : 0;
}

export function setBit(mask: BitMask, x: number, y: number, value: 0 | 1): void {
  if (x < 0 || y < 0 || x >= mask.width || y >= mask.height) return;
  mask.cells[y * mask.width + x] = value;
}

export function inkCount(mask: BitMask): number {
  let total = 0;
  for (const value of mask.cells) total += value ? 1 : 0;
  return total;
}

export function masksEqual(a: BitMask, b: BitMask): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  for (let i = 0; i < a.cells.length; i += 1) {
    if (a.cells[i] !== b.cells[i]) return false;
  }
  return true;
}

export function hamming(a: BitMask, b: BitMask): number {
  if (a.width !== b.width || a.height !== b.height) {
    return Math.max(a.cells.length, b.cells.length);
  }
  let differing = 0;
  for (let i = 0; i < a.cells.length; i += 1) {
    if (a.cells[i] !== b.cells[i]) differing += 1;
  }
  return differing;
}

export function diffBounds(a: BitMask, b: BitMask): DiffBounds | null {
  if (a.width !== b.width || a.height !== b.height) return null;
  let x0 = a.width;
  let y0 = a.height;
  let x1 = -1;
  let y1 = -1;
  let pixels = 0;
  for (let y = 0; y < a.height; y += 1) {
    for (let x = 0; x < a.width; x += 1) {
      if (a.cells[y * a.width + x] === b.cells[y * a.width + x]) continue;
      pixels += 1;
      if (x < x0) x0 = x;
      if (x >= x1) x1 = x + 1;
      if (y < y0) y0 = y;
      if (y >= y1) y1 = y + 1;
    }
  }
  return pixels ? { x0, y0, x1, y1, pixels } : null;
}

export function maskKey(mask: BitMask): string {
  return `${mask.width}x${mask.height}:${mask.cells.join("")}`;
}

export function bitmaskToBase64(mask: BitMask): string {
  const bytes = new Uint8Array(Math.ceil(mask.cells.length / 8));
  for (let i = 0; i < mask.cells.length; i += 1) {
    if (mask.cells[i]) bytes[i >> 3] |= 0x80 >> (i & 7);
  }
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function bitmaskFromBase64(width: number, height: number, encoded: string): BitMask | null {
  if (!Number.isInteger(width) || !Number.isInteger(height)) return null;
  if (width <= 0 || height <= 0 || width > 64 || height > 64) return null;
  const cells = width * height;
  if (typeof encoded !== "string" || encoded.length > 512) return null;
  let binary: string;
  try {
    binary = atob(encoded);
  } catch {
    return null;
  }
  if (binary.length * 8 < cells) return null;
  const mask = makeMask(width, height);
  for (let i = 0; i < cells; i += 1) {
    const byte = binary.charCodeAt(i >> 3);
    mask.cells[i] = (byte >> (7 - (i & 7))) & 1;
  }
  return mask;
}

export function isBadgeMask(mask: BitMask): boolean {
  return mask.width === BADGE_SIDE && mask.height === BADGE_SIDE;
}
