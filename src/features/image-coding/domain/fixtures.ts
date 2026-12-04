import { badgeToMask, type BadgeEntry, type BadgeImage } from "./badge.ts";
import { downsampleMask } from "./downsample.ts";
import { generateBadge, generateBadges } from "./generateBadge.ts";
import type { BitMask } from "./bits.ts";

const PUBLIC_BADGE_SEED = 0x2c1d0b;
export const PUBLIC_BADGE_COUNT = 8;

export const OFFICIAL_BADGE_SEED = 0x5eedc0de;

let publicCache: BadgeEntry[] | null = null;

export function badgeEntry(index: number, badge: BadgeImage): BadgeEntry {
  const number = String(index + 1).padStart(2, "0");
  return { id: `card-${index}`, label: `证-${number}`, badge };
}

export function publicBadges(): BadgeEntry[] {
  if (publicCache) return publicCache;
  publicCache = generateBadges(PUBLIC_BADGE_SEED, PUBLIC_BADGE_COUNT).map((badge, index) =>
    badgeEntry(index, badge),
  );
  return publicCache;
}

let officialCache: BadgeImage | null = null;

export function officialBadge(): BadgeImage {
  if (!officialCache) officialCache = generateBadge(OFFICIAL_BADGE_SEED, 0);
  return officialCache;
}

export function officialSignature(): BitMask {
  return downsampleMask(badgeToMask(officialBadge()), 8, 8);
}
