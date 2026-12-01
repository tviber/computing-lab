/**
 * Hidden gallery extension — server only.
 *
 * The judge grades the public eight cards plus eight more drawn from this seed.
 * The generator is public code, but the seed below never ships to the client, so
 * the hidden cards cannot be enumerated from the bundle. Hidden draws are
 * deduplicated against the public set at full resolution: a hidden card whose
 * ink mask equals a public one would be unanswerable at every resolution, so
 * keeping both would silently make stage 1 impossible.
 */

import {
  badgePrintableKey,
  badgeSignature,
  badgeToMask,
  type BadgeEntry,
  type BadgeImage,
} from "../../../src/features/image-coding/domain/badge.ts";
import { maskKey } from "../../../src/features/image-coding/domain/bits.ts";
import {
  badgeEntry,
  PUBLIC_BADGE_COUNT,
  publicBadges,
} from "../../../src/features/image-coding/domain/fixtures.ts";
import { generateBadge } from "../../../src/features/image-coding/domain/generateBadge.ts";

export const HIDDEN_BADGE_SEED = 0x9d3c51;
export const HIDDEN_BADGE_COUNT = 8;

let cache: BadgeEntry[] | null = null;

/** `证-09` … `证-16`, ids `card-h0` … `card-h7`. */
export function hiddenBadges(): BadgeEntry[] {
  if (cache) return cache;
  const seenSignatures = new Set(publicBadges().map((entry) => badgeSignature(entry.badge)));
  // Masks matter more than full signatures: two cards with the same ink mask are
  // indistinguishable at every resolution, so they must never both ship. The
  // printable key is even stricter — ivory prints as paper, so a card that only
  // differs there is indistinguishable in every print as well.
  const seenMasks = new Set(publicBadges().map((entry) => maskKey(badgeToMask(entry.badge))));
  const seenPrints = new Set(publicBadges().map((entry) => badgePrintableKey(entry.badge)));
  const hidden: BadgeEntry[] = [];
  const attempts = HIDDEN_BADGE_COUNT * 4;
  for (let index = 0; hidden.length < HIDDEN_BADGE_COUNT && index < attempts; index += 1) {
    const candidate: BadgeImage = generateBadge(HIDDEN_BADGE_SEED, index);
    const signature = badgeSignature(candidate);
    const mask = maskKey(badgeToMask(candidate));
    const printable = badgePrintableKey(candidate);
    if (seenSignatures.has(signature) || seenMasks.has(mask) || seenPrints.has(printable)) continue;
    seenSignatures.add(signature);
    seenMasks.add(mask);
    seenPrints.add(printable);
    const label = `证-${String(PUBLIC_BADGE_COUNT + hidden.length + 1).padStart(2, "0")}`;
    hidden.push({ id: `card-h${hidden.length}`, label, badge: candidate });
  }
  if (hidden.length < HIDDEN_BADGE_COUNT) {
    throw new Error(
      `hidden badge pool exhausted for seed ${HIDDEN_BADGE_SEED}: ${hidden.length}/${HIDDEN_BADGE_COUNT}`,
    );
  }
  cache = hidden;
  return hidden;
}

let galleryCache: BadgeEntry[] | null = null;

/** The full judge gallery: public eight first, then hidden eight. */
export function judgeGallery(): BadgeEntry[] {
  if (!galleryCache) galleryCache = [...publicBadges(), ...hiddenBadges()];
  return galleryCache;
}

/** Duplicate-id safety net: the gallery must never repeat a label. */
export function galleryIds(entries: readonly BadgeEntry[] = judgeGallery()): string[] {
  return entries.map((entry) => entry.id);
}

/** Re-exported so tests can build a public badge with the shared numbering. */
export { badgeEntry };
