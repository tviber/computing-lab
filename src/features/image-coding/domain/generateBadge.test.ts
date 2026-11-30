import { describe, expect, it } from "vitest";
import { badgeMaskBase64, badgePrintableKey, badgeSignature, badgeToMask } from "./badge.ts";
import { maskKey } from "./bits.ts";
import { OFFICIAL_BADGE_SEED, officialBadge, publicBadges } from "./fixtures.ts";
import { generateBadge, generateBadges } from "./generateBadge.ts";
import { maskFingerprint } from "./quantize.ts";

describe("badge generation", () => {
  it("is deterministic for a seed and index", () => {
    const first = badgeSignature(generateBadge(1234, 5));
    const second = badgeSignature(generateBadge(1234, 5));
    expect(first).toBe(second);
    expect(badgeMaskBase64(generateBadge(1234, 5))).toBe(badgeMaskBase64(generateBadge(1234, 5)));
  });

  it("gives different indices different artwork", () => {
    const signatures = new Set(
      Array.from({ length: 8 }, (_, index) => badgeSignature(generateBadge(99, index))),
    );
    expect(signatures.size).toBe(8);
  });

  it("never labels a card by a difference that printing erases", () => {
    // Two cards that differ only in ivory/or paper are indistinguishable in
    // every print, so the printable key must not be used to tell them apart.
    const cards = publicBadges();
    const printable = cards.map((entry) => badgePrintableKey(entry.badge));
    expect(new Set(printable).size).toBe(cards.length);
  });

  it("never generates two cards with the same ink mask", () => {
    const cards = publicBadges();
    const masks = cards.map((entry) => maskKey(badgeToMask(entry.badge)));
    expect(new Set(masks).size).toBe(cards.length);
    // Two cards may share an 8×8 reduction — that is the whole lesson of
    // stage 1 — so the dedupe key is the full mask, never the reduction.
    const reduced = cards.map((entry) => [...maskFingerprint(entry.badge)].join(""));
    expect(new Set(reduced).size).toBeLessThan(cards.length);
  });

  it("dedupes a batch so no two cards in it are indistinguishable", () => {
    const batch = generateBadges(7, 8);
    expect(batch).toHaveLength(8);
    expect(new Set(batch.map((badge) => badgeSignature(badge))).size).toBe(8);
    expect(new Set(batch.map((badge) => badgePrintableKey(badge))).size).toBe(8);
  });

  it("keeps the official artwork stable", () => {
    expect(badgeSignature(officialBadge())).toBe(
      badgeSignature(generateBadge(OFFICIAL_BADGE_SEED, 0)),
    );
  });
});
