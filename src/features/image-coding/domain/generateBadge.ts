import { maskKey } from "./bits.ts";
import {
  badgePrintableKey,
  badgeToMask,
  fillRect,
  makeBadge,
  setCell,
  type BadgeImage,
} from "./badge.ts";
import { makeRng, rngInt, rngShuffleIndices } from "./rng.ts";

const MARK_GRID: readonly number[] = [3, 7, 11];

export type BadgeMark = { x: number; y: number; size: 1 | 2 };

export type BadgeParams = {
  frameInset: 2 | 3;
  tabCorner: 0 | 1 | 2 | 3;
  tabLength: 2 | 3;
  stripeY: 4 | 6 | 8 | 10;
  stripeHeight: 1 | 2;
  notchEdge: 0 | 1 | 2 | 3;
  notchAt: 3 | 6 | 9 | 12;
  marks: BadgeMark[];

  colorOf: { frame: number; tab: number; stripe: number; marks: number };
};

const clampMark = (value: number): number => Math.max(2, Math.min(13, value));

function renderBadge(params: BadgeParams): BadgeImage {
  const badge = makeBadge();
  const inset = params.frameInset;
  const far = 16 - inset;

  for (let y = 0; y < 16; y += 1) {
    for (let x = 0; x < 16; x += 1) {
      if (x < inset || y < inset || x >= far || y >= far) {
        setCell(badge, x, y, params.colorOf.frame);
      }
    }
  }

  fillRect(
    badge,
    inset,
    params.stripeY,
    far,
    params.stripeY + params.stripeHeight,
    params.colorOf.stripe,
  );

  const size = params.tabLength;
  const corners: readonly [number, number][] = [
    [inset, inset],
    [far - size, inset],
    [far - size, far - size],
    [inset, far - size],
  ];
  const [tx, ty] = corners[params.tabCorner];
  fillRect(badge, tx, ty, tx + size, ty + size, params.colorOf.tab);

  for (const mark of params.marks) {
    fillRect(badge, mark.x, mark.y, mark.x + mark.size, mark.y + mark.size, params.colorOf.marks);
  }

  const notchAt = params.notchAt;
  const depth = inset;
  if (params.notchEdge === 0) fillRect(badge, notchAt, 0, notchAt + 2, depth, 0);
  else if (params.notchEdge === 1) fillRect(badge, 16 - depth, notchAt, 16, notchAt + 2, 0);
  else if (params.notchEdge === 2) fillRect(badge, notchAt, 16 - depth, notchAt + 2, 16, 0);
  else fillRect(badge, 0, notchAt, depth, notchAt + 2, 0);

  return badge;
}

function familyParams(seed: number, family: number): BadgeParams {
  const rng = makeRng((seed ^ Math.imul(family + 1, 0x9e3779b1)) >>> 0);
  const offset = family % 4;
  const order = rngShuffleIndices(rng, MARK_GRID.length * MARK_GRID.length);
  const marks: BadgeMark[] = order.slice(0, 2).map((slot) => ({
    x: MARK_GRID[slot % 3],
    y: MARK_GRID[Math.floor(slot / 3)],
    size: 1,
  }));

  if (marks[0].x === marks[1].x && marks[0].y === marks[1].y) {
    marks[1] = { x: MARK_GRID[(marks[0].y + 1) % 3], y: marks[0].y, size: 1 };
  }
  return {
    frameInset: family % 2 === 0 ? 2 : 3,
    tabCorner: rngInt(rng, 0, 3) as BadgeParams["tabCorner"],
    tabLength: (family + offset) % 2 === 0 ? 2 : 3,
    stripeY: [4, 6, 8, 10][(family + offset) % 4] as BadgeParams["stripeY"],
    stripeHeight: family % 3 === 0 ? 1 : 2,
    notchEdge: rngInt(rng, 0, 3) as BadgeParams["notchEdge"],
    notchAt: [3, 6, 9, 12][(family * 2 + offset) % 4] as BadgeParams["notchAt"],
    marks,
    colorOf: { frame: family % 2 === 0 ? 1 : 4, tab: 3, stripe: 2, marks: 8 },
  };
}

function badgeParams(seed: number, index: number): BadgeParams {
  const base = familyParams(seed, Math.floor(index / 2));
  const variant = index % 2;
  const anchor = base.marks[0];
  const shift = anchor.x >= 9 ? -2 : 2;
  const gesture: BadgeMark =
    variant === 0
      ? { x: clampMark(anchor.x), y: clampMark(anchor.y), size: 2 }
      : { x: clampMark(anchor.x + shift), y: clampMark(anchor.y + shift), size: 1 };
  return {
    ...base,
    marks: [gesture, base.marks[1]],
    colorOf: { ...base.colorOf, stripe: variant === 0 ? 2 : 7 },
  };
}

export function generateBadge(seed: number, index: number): BadgeImage {
  return renderBadge(badgeParams(seed, index));
}

export function generateBadges(seed: number, count: number): BadgeImage[] {
  const out: BadgeImage[] = [];
  const seenMasks = new Set<string>();
  const seenPrints = new Set<string>();
  const attempts = Math.max(count * 4, 16);
  for (let index = 0; out.length < count && index < attempts; index += 1) {
    const badge = generateBadge(seed, index);
    const mask = maskKey(badgeToMask(badge));
    const printable = badgePrintableKey(badge);
    if (seenMasks.has(mask) || seenPrints.has(printable)) continue;
    seenMasks.add(mask);
    seenPrints.add(printable);
    out.push(badge);
  }
  if (out.length < count) {
    throw new Error(`badge pool exhausted for seed ${seed}: ${out.length}/${count}`);
  }
  return out;
}
