import type { BadgeImage } from "./badge.ts";
import { badgeLuminance } from "./badge.ts";
import { downsampleMask, downsampleValues } from "./downsample.ts";
import type { BitMask } from "./bits.ts";
import { TO_PAPER } from "./palette.ts";
import type { MappingTable } from "./quantize.ts";

export type MaskSignature = { kind: "mask"; n: number; bits: string };
export type TonerSignature = { kind: "toner"; cells: string };
export type BudgetSignature = {
  kind: "budget";
  width: number;
  height: number;
  bits: 1 | 2 | 3;
  levels: string;
};
export type ForgeSignature = { kind: "forge"; bits: string };

export type CodingSignature = MaskSignature | TonerSignature | BudgetSignature | ForgeSignature;

const BASE36_CHARS = "0123456789abcdefghijklmnopqrstuvwxyz";
const luminanceCache = new WeakMap<Uint8Array, Uint8Array>();

function getLuminance(badge: BadgeImage): Uint8Array {
  let lum = luminanceCache.get(badge.cells);
  if (!lum) {
    lum = badgeLuminance(badge);
    luminanceCache.set(badge.cells, lum);
  }
  return lum;
}

export function maskSignatureAt(mask: BitMask, n: number): MaskSignature {
  const small = downsampleMask(mask, n, n);
  const cells = small.cells;
  let bits = "";
  for (let i = 0; i < cells.length; i += 1) bits += cells[i] ? "1" : "0";
  return { kind: "mask", n, bits };
}

export function tonerSignature(badge: BadgeImage, table: MappingTable): TonerSignature {
  const src = badge.cells;
  const len = src.length;
  // Map source color index (0..SOURCE_COLOR_COUNT) directly to printed cell token string
  const lut = new Array<string>(table.length + 1);
  lut[0] = "0";
  for (let c = 0; c < table.length; c += 1) {
    const target = table[c];
    lut[c + 1] = target === TO_PAPER ? "0" : String(target + 1);
  }
  const parts = new Array<string>(len);
  for (let i = 0; i < len; i += 1) {
    parts[i] = lut[src[i]] ?? "0";
  }
  return { kind: "toner", cells: parts.join(",") };
}

export function levelCount(bits: 1 | 2 | 3): number {
  return 1 << bits;
}

export function budgetSignature(
  badge: BadgeImage,
  width: number,
  height: number,
  bits: 1 | 2 | 3,
): BudgetSignature {
  const levels = levelCount(bits);
  const maxLevel = levels - 1;
  const luminance = getLuminance(badge);
  const means = downsampleValues(luminance, badge.width, badge.height, width, height);
  let out = "";
  for (let i = 0; i < means.length; i += 1) {
    const lv = (means[i] * levels) >> 8;
    out += BASE36_CHARS[lv > maxLevel ? maxLevel : lv];
  }
  return { kind: "budget", width, height, bits, levels: out };
}

export function signatureKey(signature: CodingSignature): string {
  switch (signature.kind) {
    case "mask":
      return `mask:${signature.n}:${signature.bits}`;
    case "forge":
      return `forge:${signature.bits}`;
    case "toner":
      return `toner:${signature.cells}`;
    case "budget":
      return `budget:${signature.width}x${signature.height}x${signature.bits}:${signature.levels}`;
  }
}
