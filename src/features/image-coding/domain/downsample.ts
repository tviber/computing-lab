/**
 * The one downsampling rule of this lab, used by stages 1, 2 and 5.
 *
 * Source pixels are binned into w×h target cells with floor boundaries
 * (`x0 = floor(cx * W / w)`), so non-divisor sizes stay deterministic and
 * cells differ in area by at most one row/column — an honest property of the
 * rule, not a bug.
 *
 * Two reductions share the same binning:
 *   - `downsampleMask` — a cell is ink iff at least half of its pixels are ink
 *     (ties become ink). Stage 1 and the stage-2 forge code use this.
 *   - `downsampleValues` — a cell is the floor average of the underlying
 *     integer values (used for brightness levels in stage 5).
 */

import { makeMask, type BitMask } from "./bits.ts";

export const MIN_SIDE = 2;
export const MAX_SIDE = 16;

export type CellBounds = { x0: number; y0: number; x1: number; y1: number };

/** Cell [cx,cy] of a w×h grid covers rows [y0,y1) × columns [x0,x1). */
export function cellBounds(
  sourceWidth: number,
  sourceHeight: number,
  w: number,
  h: number,
  cx: number,
  cy: number,
): CellBounds {
  return {
    x0: Math.floor((cx * sourceWidth) / w),
    x1: Math.floor(((cx + 1) * sourceWidth) / w),
    y0: Math.floor((cy * sourceHeight) / h),
    y1: Math.floor(((cy + 1) * sourceHeight) / h),
  };
}

/** Ink pixels vs total pixels inside one target cell's source region. */
export function cellStats(
  mask: BitMask,
  w: number,
  h: number,
  cx: number,
  cy: number,
): { on: number; total: number } {
  const { x0, y0, x1, y1 } = cellBounds(mask.width, mask.height, w, h, cx, cy);
  let on = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) on += mask.cells[y * mask.width + x] ? 1 : 0;
  }
  return { on, total: Math.max(1, (y1 - y0) * (x1 - x0)) };
}

/** Majority-threshold downsample: `2 * on >= total` becomes ink (ties → ink). */
export function downsampleMask(mask: BitMask, w: number, h: number): BitMask {
  const out = makeMask(w, h);
  for (let cy = 0; cy < h; cy += 1) {
    for (let cx = 0; cx < w; cx += 1) {
      const { on, total } = cellStats(mask, w, h, cx, cy);
      out.cells[cy * w + cx] = 2 * on >= total ? 1 : 0;
    }
  }
  return out;
}

/**
 * Floor-average downsample of an integer grid (0..maxValue) into w×h cells.
 * Stage 5 quantises each cell's brightness into levels first, then averages
 * the levels inside every target cell.
 */
export function downsampleValues(
  values: Uint8Array,
  width: number,
  height: number,
  w: number,
  h: number,
): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let cy = 0; cy < h; cy += 1) {
    for (let cx = 0; cx < w; cx += 1) {
      const { x0, y0, x1, y1 } = cellBounds(width, height, w, h, cx, cy);
      let sum = 0;
      let count = 0;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          sum += values[y * width + x];
          count += 1;
        }
      }
      out[cy * w + cx] = count ? Math.floor(sum / count) : 0;
    }
  }
  return out;
}

/** The source pixels of one target cell as row-major 0/1 rows (UI inspector). */
export function cellRegion(
  mask: BitMask,
  w: number,
  h: number,
  cx: number,
  cy: number,
): number[][] {
  const { x0, y0, x1, y1 } = cellBounds(mask.width, mask.height, w, h, cx, cy);
  const rows: number[][] = [];
  for (let y = y0; y < y1; y += 1) {
    const row: number[] = [];
    for (let x = x0; x < x1; x += 1) row.push(mask.cells[y * mask.width + x] ? 1 : 0);
    rows.push(row);
  }
  return rows;
}

/** Clamps a side length (or transfer dimension) into 2..16. */
export function clampSide(raw: unknown, fallback: number | null = null): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  const rounded = Math.round(raw);
  if (rounded < MIN_SIDE || rounded > MAX_SIDE) return fallback;
  return rounded;
}
