/**
 * The five signals the sender actually transmits.
 *
 * Each stage compresses the same 16×16 badge with a different lossy step and
 * compares the resulting strings across the whole gallery:
 *   stage 1 — an n×n majority-threshold mask,
 *   stage 2 — a forged 16×16 mask reduced to the official 8×8 code,
 *   stage 3 — the badge printed through the nearest-toner table of a loadout,
 *   stage 4 — the badge printed through a hand-written mapping table,
 *   stage 5 — a w×h grid of brightness levels under a bit budget.
 *
 * The judge only ever compares these strings, so "the receiver can tell two
 * cards apart" is literally "their signals differ".
 */

import type { BadgeImage } from "./badge.ts";
import { badgeLuminance, badgeToMask } from "./badge.ts";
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

/** Stage 1: the n×n majority reduction of a badge's ink mask. */
export function maskSignatureAt(mask: BitMask, n: number): MaskSignature {
  const small = downsampleMask(mask, n, n);
  return { kind: "mask", n, bits: small.cells.join("") };
}

/** Same, straight from a badge. */
export function badgeMaskSignatureAt(badge: BadgeImage, n: number): MaskSignature {
  return maskSignatureAt(badgeToMask(badge), n);
}

/** Stage 2: the official 8×8 pass code of a submitted 16×16 board. */
export function forgeSignature(board: BitMask): ForgeSignature {
  const small = downsampleMask(board, 8, 8);
  return { kind: "forge", bits: small.cells.join("") };
}

/** Stages 3 and 4: the printed badge, one toner index per cell. */
export function tonerSignature(badge: BadgeImage, table: MappingTable): TonerSignature {
  const printed = quantizeBadge(badge, table);
  return { kind: "toner", cells: printed.cells.join(",") };
}

/** Number of brightness levels a colour depth provides. */
export function levelCount(bits: 1 | 2 | 3): number {
  return 1 << bits;
}

/**
 * Stage 5: average each w×h cell's brightness, then quantise that average into
 * `2^bits` levels. Averaging happens on the raw 0..255 brightness so a 14-point
 * ink difference survives a coarse grid; quantising per pixel first would throw
 * that difference away before the average ever saw it.
 */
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

/** The compared payload of a signature — what uniqueness is measured on. */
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
