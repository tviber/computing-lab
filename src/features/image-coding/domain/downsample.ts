import { makeMask, type BitMask } from "./bits.ts";

export const MIN_SIDE = 2;
export const MAX_SIDE = 16;

export type CellBounds = { x0: number; y0: number; x1: number; y1: number };

function cellBounds(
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

function cellStats(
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

export function clampSide(raw: unknown, fallback: number | null = null): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  const rounded = Math.round(raw);
  if (rounded < MIN_SIDE || rounded > MAX_SIDE) return fallback;
  return rounded;
}
