import { describe, expect, it } from "vitest";
import {
  BADGE_SIDE,
  bitmaskFromBase64,
  bitmaskToBase64,
  diffBounds,
  hamming,
  inkCount,
  isBadgeMask,
  makeMask,
  maskKey,
  masksEqual,
  setBit,
  getBit,
} from "./bits.ts";
import { downsampleMask } from "./downsample.ts";

function checkerboard2(): ReturnType<typeof makeMask> {
  const mask = makeMask(2, 2);
  setBit(mask, 0, 0, 1);
  setBit(mask, 1, 1, 1);
  return mask;
}

describe("bit masks", () => {
  it("starts empty and reads back what was set", () => {
    const mask = makeMask(4, 3);
    expect(inkCount(mask)).toBe(0);
    setBit(mask, 3, 2, 1);
    expect(getBit(mask, 3, 2)).toBe(1);
    expect(inkCount(mask)).toBe(1);
  });

  it("ignores writes outside the grid", () => {
    const mask = makeMask(2, 2);
    setBit(mask, 2, 0, 1);
    setBit(mask, 0, -1, 1);
    expect(inkCount(mask)).toBe(0);
  });

  it("counts hamming distance symmetrically", () => {
    const a = checkerboard2();
    const b = makeMask(2, 2);
    expect(hamming(a, b)).toBe(2);
    expect(hamming(b, a)).toBe(2);
  });

  it("reports no difference bounds for identical masks", () => {
    expect(diffBounds(checkerboard2(), checkerboard2())).toBeNull();
  });

  it("bounds the box where two masks disagree", () => {
    const a = makeMask(8, 8);
    const b = makeMask(8, 8);
    setBit(b, 2, 3, 1);
    setBit(b, 4, 5, 1);
    // Bounds are half-open: x1/y1 are one past the last differing cell.
    expect(diffBounds(a, b)).toEqual({ x0: 2, y0: 3, x1: 5, y1: 6, pixels: 2 });
  });

  it("round-trips through base64", () => {
    const mask = makeMask(BADGE_SIDE, BADGE_SIDE);
    setBit(mask, 0, 0, 1);
    setBit(mask, 15, 15, 1);
    const encoded = bitmaskToBase64(mask);
    const decoded = bitmaskFromBase64(BADGE_SIDE, BADGE_SIDE, encoded);
    expect(decoded).not.toBeNull();
    expect(masksEqual(decoded!, mask)).toBe(true);
    expect(maskKey(decoded!)).toBe(maskKey(mask));
  });

  it("rejects payloads that are too short, too long, or not base64", () => {
    expect(bitmaskFromBase64(BADGE_SIDE, BADGE_SIDE, "")).toBeNull();
    expect(bitmaskFromBase64(BADGE_SIDE, BADGE_SIDE, "!!!not-base64!!!")).toBeNull();
    expect(bitmaskFromBase64(BADGE_SIDE, BADGE_SIDE, "A".repeat(600))).toBeNull();
    expect(bitmaskFromBase64(0, BADGE_SIDE, "AAAA")).toBeNull();
    expect(bitmaskFromBase64(65, BADGE_SIDE, "AAAA")).toBeNull();
  });

  it("accepts only the 16×16 grid as a badge mask", () => {
    expect(isBadgeMask(makeMask(16, 16))).toBe(true);
    expect(isBadgeMask(makeMask(8, 8))).toBe(false);
    expect(isBadgeMask(makeMask(16, 8))).toBe(false);
  });
});

describe("downsample block majority", () => {
  it("sends 1 only when at least half the block is ink", () => {
    // A 2×2 block with exactly two ink cells is a tie; the rule breaks ties to 1.
    const tie = checkerboard2();
    expect(downsampleMask(tie, 1, 1).cells[0]).toBe(1);
  });

  it("collapses a block whose ink is the minority to 0", () => {
    const mask = makeMask(2, 2);
    setBit(mask, 0, 0, 1);
    expect(downsampleMask(mask, 1, 1).cells[0]).toBe(0);
  });

  it("covers every source cell exactly once for non-divisible sizes", () => {
    const mask = makeMask(16, 16);
    for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) setBit(mask, x, y, 1);
    for (const side of [3, 5, 6, 7, 9, 11, 13, 15]) {
      const reduced = downsampleMask(mask, side, side);
      expect(reduced.width).toBe(side);
      expect(inkCount(reduced)).toBe(side * side);
    }
  });

  it("produces identical signals for two cards whose difference is a minority in one block", () => {
    const a = makeMask(16, 16);
    const b = makeMask(16, 16);
    setBit(b, 0, 0, 1);
    expect(masksEqual(downsampleMask(a, 8, 8), downsampleMask(b, 8, 8))).toBe(true);
  });
});
