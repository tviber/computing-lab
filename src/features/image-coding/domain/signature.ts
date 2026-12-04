import type { BadgeImage } from "./badge.ts";
import { badgeLuminance } from "./badge.ts";
import { downsampleMask, downsampleValues } from "./downsample.ts";
import type { BitMask } from "./bits.ts";
import { quantizeBadge, type MappingTable } from "./quantize.ts";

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

export function maskSignatureAt(mask: BitMask, n: number): MaskSignature {
  const small = downsampleMask(mask, n, n);
  return { kind: "mask", n, bits: small.cells.join("") };
}

export function tonerSignature(badge: BadgeImage, table: MappingTable): TonerSignature {
  const printed = quantizeBadge(badge, table);
  return { kind: "toner", cells: printed.cells.join(",") };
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
  const luminance = badgeLuminance(badge);
  const means = downsampleValues(luminance, badge.width, badge.height, width, height);
  const cells: string[] = [];
  for (const mean of means) {
    const level = Math.min(levels - 1, Math.floor((mean * levels) / 256));
    cells.push(level.toString(36));
  }
  return { kind: "budget", width, height, bits, levels: cells.join("") };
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
