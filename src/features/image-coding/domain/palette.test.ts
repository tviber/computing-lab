import { describe, expect, it } from "vitest";
import {
  SOURCE_COLORS,
  TONER_RACK,
  TO_PAPER,
  PAPER,
  sourceColor,
  tonerColor,
  cellLuminance,
} from "./palette.ts";
import {
  countOverrides,
  nnTable,
  printedMask,
  quantizeBadge,
  sanitizeBits,
  sanitizeSide,
  sanitizeSubset,
  sanitizeTable,
  sanitizeTransfer,
  usedToners,
} from "./quantize.ts";
import { mergedColorPairs } from "./territories.ts";
import { publicBadges } from "./fixtures.ts";
import { badgeSignature } from "./badge.ts";

const ALL_TONERS = [0, 1, 2, 3, 4, 5, 6, 7];

describe("palette plane", () => {
  it("ships eight source inks and eight cartridges", () => {
    expect(SOURCE_COLORS).toHaveLength(8);
    expect(TONER_RACK).toHaveLength(8);
  });

  it("keeps paper lighter and duller than every source ink", () => {
    expect(PAPER.lightness).toBeGreaterThan(90);
    expect(PAPER.saturation).toBeLessThan(10);
  });

  it("sorts luminances from ink to paper", () => {
    expect(cellLuminance(1)).toBeLessThan(cellLuminance(0));
    expect(cellLuminance(0)).toBeGreaterThan(200);
  });

  it("resolves names for every legal index", () => {
    for (let index = 1; index <= 8; index += 1) {
      expect(sourceColor(index).name.length).toBeGreaterThan(0);
    }
    for (const index of ALL_TONERS) expect(tonerColor(index).name.length).toBeGreaterThan(0);
  });
});

describe("nearest-toner table", () => {
  it("maps every source ink to a loaded cartridge or to paper", () => {
    const table = nnTable([0, 6]);
    expect(table).toHaveLength(8);
    for (const target of table) expect(target === TO_PAPER || [0, 6].includes(target)).toBe(true);
  });

  it("uses only the cartridges that actually win a source ink", () => {
    expect(usedToners(nnTable([0, 1, 2, 3, 4, 5, 6, 7])).length).toBeLessThanOrEqual(8);
    expect(usedToners(nnTable([0]))).toEqual([0]);
  });

  it("counts table edits against a reference", () => {
    const base = nnTable([0, 1, 2, 3]);
    expect(countOverrides(base, base)).toBe(0);
    const edited = [...base];
    edited[3] = TO_PAPER;
    expect(countOverrides(edited, base)).toBe(1);
  });

  it("clamps every sanitiser to the legal domain", () => {
    expect(sanitizeSubset([4, 0, 0, 3])).toEqual([0, 3, 4]);
    expect(sanitizeSubset([0, 9])).toBeNull();
    expect(sanitizeSubset([0, -1])).toBeNull();
    expect(sanitizeSubset("nope")).toBeNull();
    expect(sanitizeTable([0, 1, 2])).toBeNull();
    expect(sanitizeTable([0, 1, 2, 3, 4, 5, 6, 99])).toBeNull();
    expect(sanitizeTable([0, 1, 2, 3, 4, 5, 6, 7], [0, 1])).toBeNull();
    expect(sanitizeBits(4)).toBeNull();
    expect(sanitizeBits("2")).toBeNull();
    expect(sanitizeBits(3)).toBe(3);
    expect(sanitizeSide(1)).toBeNull();
    expect(sanitizeSide(2.5)).toBeNull();
    expect(sanitizeSide(8.5)).toBeNull();
    expect(sanitizeSide("8")).toBeNull();
    expect(sanitizeSide(17)).toBeNull();
    expect(sanitizeSide(16)).toBe(16);
    expect(sanitizeTransfer(4, 5, 2)).toEqual({ width: 4, height: 5, bits: 2 });
    expect(sanitizeTransfer(17, 5, 2)).toBeNull();
    expect(sanitizeTransfer(2.5, 5, 2)).toBeNull();
    expect(sanitizeTransfer(8.5, 5, 2)).toBeNull();
  });
});

describe("the magenta trap", () => {
  // Stage 3's whole lesson: adding magenta merges indigo and rosewood into one
  // territory, so a loadout with magenta can be worse than one without it.
  const withMagenta = [0, 1, 2, 7];
  const withoutMagenta = [0, 1, 2, 6];

  it("merges indigo and rosewood when magenta is loaded", () => {
    const table = nnTable(withMagenta);
    const indigo = table[1];
    const rosewood = table[6];
    expect(indigo).toBe(7);
    expect(rosewood).toBe(7);
    const pairs = mergedColorPairs(table);
    expect(pairs.some((pair) => pair.aIndex === 2 && pair.bIndex === 7)).toBe(true);
  });

  it("keeps indigo and rosewood apart without magenta", () => {
    const table = nnTable(withoutMagenta);
    expect(table[1]).not.toBe(table[6]);
    const pairs = mergedColorPairs(table);
    expect(pairs.some((pair) => pair.aIndex === 2 && pair.bIndex === 7)).toBe(false);
  });
});

describe("quantisation is deterministic and printable", () => {
  it("prints every card through the same table without changing its size", () => {
    for (const entry of publicBadges()) {
      const printed = quantizeBadge(entry.badge, nnTable(ALL_TONERS));
      expect(printed.width).toBe(entry.badge.width);
      expect(printed.height).toBe(entry.badge.height);
      expect(printedMask(entry.badge)).toHaveLength(16 * 16);
    }
  });

  it("gives a card the same printable fingerprint on repeated calls", () => {
    const [first] = publicBadges();
    const table = nnTable([0, 2]);
    expect(badgeSignature(quantizeBadge(first.badge, table))).toBe(
      badgeSignature(quantizeBadge(first.badge, table)),
    );
  });
});
