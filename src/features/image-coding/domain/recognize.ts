/**
 * Closed-set identification over a badge gallery.
 *
 * The judge question is the honest inverse problem: "after this lossy step,
 * could a decoder still tell every card apart?" Every member is reduced with
 * the same fixed rule and compared in the *compressed* space — the judge never
 * looks at detail the encoding no longer contains.
 *
 * A member is identified iff no other member produces the same signal. Because
 * every member is also a query, that is exactly "the signals are pairwise
 * different".
 */

import type { BadgeImage } from "./badge.ts";
import { badgeToMask } from "./badge.ts";
import { bitmaskToBase64, diffBounds, type BitMask, type DiffBounds } from "./bits.ts";
import type { CollisionEvidence, CollisionPair, PackedBits } from "./protocol.ts";

export type GalleryEntry = { id: string; label: string; badge: BadgeImage };

export type GalleryVerdict = {
  id: string;
  label: string;
  ok: boolean;
  /** Members (besides the query itself) whose signal is identical. */
  collidedWith: { id: string; label: string }[];
};

export type GalleryReport = {
  verdicts: GalleryVerdict[];
  identified: number;
  total: number;
  accuracy: number;
};

/** Scores one signature function over the whole gallery. */
export function judgeGallery(
  entries: readonly GalleryEntry[],
  signatureOf: (entry: GalleryEntry) => string,
): GalleryReport {
  const signals = entries.map((entry) => ({ entry, key: signatureOf(entry) }));
  const counts = new Map<string, number>();
  for (const signal of signals) counts.set(signal.key, (counts.get(signal.key) ?? 0) + 1);
  const verdicts = signals.map(({ entry, key }) => {
    const collidedWith =
      (counts.get(key) ?? 0) > 1
        ? signals
            .filter((other) => other.key === key && other.entry.id !== entry.id)
            .map((other) => ({ id: other.entry.id, label: other.entry.label }))
        : [];
    return { id: entry.id, label: entry.label, ok: collidedWith.length === 0, collidedWith };
  });
  const identified = verdicts.filter((verdict) => verdict.ok).length;
  return {
    verdicts,
    identified,
    total: verdicts.length,
    accuracy: verdicts.length ? identified / verdicts.length : 0,
  };
}

/** Every pair of members whose signals collide (capped for the payload). */
export function confusionPairs(
  entries: readonly GalleryEntry[],
  signatureOf: (entry: GalleryEntry) => string,
  limit = 12,
): CollisionPair[] {
  const signals = entries.map((entry) => ({ entry, key: signatureOf(entry) }));
  const pairs: CollisionPair[] = [];
  for (let i = 0; i < signals.length && pairs.length < limit; i += 1) {
    for (let j = i + 1; j < signals.length && pairs.length < limit; j += 1) {
      if (signals[i].key !== signals[j].key) continue;
      pairs.push({
        aId: signals[i].entry.id,
        aLabel: signals[i].entry.label,
        bId: signals[j].entry.id,
        bLabel: signals[j].entry.label,
      });
    }
  }
  return pairs;
}

function packBits(mask: BitMask): PackedBits {
  return { width: mask.width, height: mask.height, b64: bitmaskToBase64(mask) };
}

/**
 * Serialisable evidence for one colliding pair: both 16×16 originals, both
 * reduced grids and the bounding box where the originals disagree. The stage-1
 * panel draws that box over the full-resolution card; stages 3–5 use the same
 * shape with the printed grid in `color`.
 */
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

/** Evidence for a printed pair: the toner-space grids ride along as `color`. */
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
