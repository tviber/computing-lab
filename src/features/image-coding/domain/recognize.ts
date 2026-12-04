import type { BadgeImage } from "./badge.ts";
import { badgeToMask } from "./badge.ts";
import { bitmaskToBase64, diffBounds, type BitMask, type DiffBounds } from "./bits.ts";
import type { CollisionEvidence, CollisionPair, PackedBits } from "./protocol.ts";

export type GalleryEntry = { id: string; label: string; badge: BadgeImage };

export type GalleryVerdict = {
  id: string;
  label: string;
  ok: boolean;

  collidedWith: { id: string; label: string }[];
};

export type GalleryReport = {
  verdicts: GalleryVerdict[];
  identified: number;
  total: number;
  accuracy: number;
};

export function judgeAndCollisions(
  entries: readonly GalleryEntry[],
  signatureOf: (entry: GalleryEntry) => string,
  limit = 12,
): { report: GalleryReport; collisions: CollisionPair[] } {
  const len = entries.length;
  const keys = new Array<string>(len);
  const buckets = new Map<string, GalleryEntry[]>();
  for (let i = 0; i < len; i += 1) {
    const entry = entries[i];
    const key = signatureOf(entry);
    keys[i] = key;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(entry);
    else buckets.set(key, [entry]);
  }

  const verdicts = new Array<GalleryVerdict>(len);
  let identified = 0;
  for (let i = 0; i < len; i += 1) {
    const entry = entries[i];
    const bucket = buckets.get(keys[i])!;
    if (bucket.length === 1) {
      identified += 1;
      verdicts[i] = { id: entry.id, label: entry.label, ok: true, collidedWith: [] };
    } else {
      const collidedWith: { id: string; label: string }[] = [];
      for (let k = 0; k < bucket.length; k += 1) {
        const other = bucket[k];
        if (other.id !== entry.id) collidedWith.push({ id: other.id, label: other.label });
      }
      verdicts[i] = {
        id: entry.id,
        label: entry.label,
        ok: collidedWith.length === 0,
        collidedWith,
      };
      if (collidedWith.length === 0) identified += 1;
    }
  }

  const pairs: CollisionPair[] = [];
  if (identified < len) {
    for (const bucket of buckets.values()) {
      if (bucket.length < 2) continue;
      for (let i = 0; i < bucket.length && pairs.length < limit; i += 1) {
        for (let j = i + 1; j < bucket.length && pairs.length < limit; j += 1) {
          pairs.push({
            aId: bucket[i].id,
            aLabel: bucket[i].label,
            bId: bucket[j].id,
            bLabel: bucket[j].label,
          });
        }
      }
      if (pairs.length >= limit) break;
    }
  }

  return {
    report: {
      verdicts,
      identified,
      total: len,
      accuracy: len ? identified / len : 0,
    },
    collisions: pairs,
  };
}

export function judgeGallery(
  entries: readonly GalleryEntry[],
  signatureOf: (entry: GalleryEntry) => string,
): GalleryReport {
  return judgeAndCollisions(entries, signatureOf, 0).report;
}

export function confusionPairs(
  entries: readonly GalleryEntry[],
  signatureOf: (entry: GalleryEntry) => string,
  limit = 12,
): CollisionPair[] {
  const buckets = new Map<string, GalleryEntry[]>();
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const key = signatureOf(entry);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(entry);
    else buckets.set(key, [entry]);
  }
  const pairs: CollisionPair[] = [];
  for (const bucket of buckets.values()) {
    if (bucket.length < 2) continue;
    for (let i = 0; i < bucket.length && pairs.length < limit; i += 1) {
      for (let j = i + 1; j < bucket.length && pairs.length < limit; j += 1) {
        pairs.push({
          aId: bucket[i].id,
          aLabel: bucket[i].label,
          bId: bucket[j].id,
          bLabel: bucket[j].label,
        });
      }
    }
    if (pairs.length >= limit) break;
  }
  return pairs;
}

function packBits(mask: BitMask): PackedBits {
  return { width: mask.width, height: mask.height, b64: bitmaskToBase64(mask) };
}

export function encodeEvidence(
  a: GalleryEntry,
  b: GalleryEntry,
  aSmall: BitMask,
  bSmall: BitMask,
  diff: DiffBounds | null,
): CollisionEvidence {
  return {
    a: {
      id: a.id,
      label: a.label,
      full: packBits(badgeToMask(a.badge)),
      small: packBits(aSmall),
    },
    b: {
      id: b.id,
      label: b.label,
      full: packBits(badgeToMask(b.badge)),
      small: packBits(bSmall),
    },
    diff: diff ?? diffBounds(badgeToMask(a.badge), badgeToMask(b.badge)),
  };
}

export function encodePrintedEvidence(
  a: GalleryEntry,
  b: GalleryEntry,
  aSmall: BitMask,
  bSmall: BitMask,
  aPrinted: BitMask,
  bPrinted: BitMask,
): CollisionEvidence {
  const base = encodeEvidence(a, b, aSmall, bSmall, diffBounds(aSmall, bSmall));
  return {
    a: { ...base.a, color: packBits(aPrinted) },
    b: { ...base.b, color: packBits(bPrinted) },
    diff: base.diff,
  };
}
