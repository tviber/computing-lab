/**
 * The published half of the gallery.
 *
 * Eight cards ship with the bundle (their seed is public — students may inspect
 * the generator, not the answer), and eight more live behind a server-only seed
 * in `server/judge/image-coding/hiddenSet.ts`. The official artwork for stage 2
 * uses its own seed so it is never one of the eight public cards.
 */

import { badgeToMask, type BadgeEntry, type BadgeImage } from "./badge.ts";
import { downsampleMask } from "./downsample.ts";
import { generateBadge, generateBadges } from "./generateBadge.ts";
import type { BitMask } from "./bits.ts";

/** Seed behind the eight public cards (shipped with the bundle). */
export const PUBLIC_BADGE_SEED = 0x2c1d0b;
export const PUBLIC_BADGE_COUNT = 8;

/** Independent seed for the stage-2 official artwork. */
export const OFFICIAL_BADGE_SEED = 0x5eedc0de;

let publicCache: BadgeEntry[] | null = null;

/** `证-01` … `证-08`, ids `card-0` … `card-7`. */
export function badgeEntry(index: number, badge: BadgeImage): BadgeEntry {
  const number = String(index + 1).padStart(2, "0");
  return { id: `card-${index}`, label: `证-${number}`, badge };
}

/** The eight public cards, generated once per process. */
export function publicBadges(): BadgeEntry[] {
  if (publicCache) return publicCache;
  publicCache = generateBadges(PUBLIC_BADGE_SEED, PUBLIC_BADGE_COUNT).map((badge, index) =>
    badgeEntry(index, badge),
  );
  return publicCache;
}

let officialCache: BadgeImage | null = null;

/** The stage-2 official artwork — never one of the public cards. */
export function officialBadge(): BadgeImage {
  if (!officialCache) officialCache = generateBadge(OFFICIAL_BADGE_SEED, 0);
  return officialCache;
}

/** The official 8×8 pass code the submitted board has to reproduce. */
export function officialSignature(): BitMask {
  return downsampleMask(badgeToMask(officialBadge()), 8, 8);
}
