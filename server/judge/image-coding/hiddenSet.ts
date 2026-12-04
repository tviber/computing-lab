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

export function hiddenBadges(): BadgeEntry[] {
  if (cache) return cache;
  const seenSignatures = new Set(publicBadges().map((entry) => badgeSignature(entry.badge)));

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

export function judgeGallery(): BadgeEntry[] {
  if (!galleryCache) galleryCache = [...publicBadges(), ...hiddenBadges()];
  return galleryCache;
}

export function galleryIds(entries: readonly BadgeEntry[] = judgeGallery()): string[] {
  return entries.map((entry) => entry.id);
}

export { badgeEntry };
