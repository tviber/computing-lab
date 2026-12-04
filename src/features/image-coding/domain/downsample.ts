import { makeMask, type BitMask } from "./bits.ts";

export const MIN_SIDE = 2;
export const MAX_SIDE = 16;

export type CellBounds = { x0: number; y0: number; x1: number; y1: number };

const boundsCache = new Map<number, Int32Array>();

function getBounds(srcLen: number, dstLen: number): Int32Array {
  const key = (srcLen << 8) | dstLen;
  let arr = boundsCache.get(key);
  if (!arr) {
    arr = new Int32Array(dstLen + 1);
    for (let i = 0; i <= dstLen; i += 1) arr[i] = Math.floor((i * srcLen) / dstLen);
    boundsCache.set(key, arr);
  }
  return arr;
}

export function downsampleMask(mask: BitMask, w: number, h: number): BitMask {
  const out = makeMask(w, h);
  const srcW = mask.width;
  const srcH = mask.height;
  const src = mask.cells;
  const dst = out.cells;

  const xBounds = getBounds(srcW, w);
  const yBounds = getBounds(srcH, h);

  for (let cy = 0; cy < h; cy += 1) {
    const y0 = yBounds[cy];
    const y1 = yBounds[cy + 1];
    const dy = y1 - y0;
    const rowDst = cy * w;
    for (let cx = 0; cx < w; cx += 1) {
      const x0 = xBounds[cx];
      const x1 = xBounds[cx + 1];
      const total = Math.max(1, dy * (x1 - x0));
      let on = 0;
      for (let y = y0; y < y1; y += 1) {
        const rowSrc = y * srcW;
        for (let x = x0; x < x1; x += 1) {
          if (src[rowSrc + x]) on += 1;
        }
      }
      dst[rowDst + cx] = 2 * on >= total ? 1 : 0;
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
  const xBounds = getBounds(width, w);
  const yBounds = getBounds(height, h);

  for (let cy = 0; cy < h; cy += 1) {
    const y0 = yBounds[cy];
    const y1 = yBounds[cy + 1];
    const dy = y1 - y0;
    const rowDst = cy * w;
    for (let cx = 0; cx < w; cx += 1) {
      const x0 = xBounds[cx];
      const x1 = xBounds[cx + 1];
      const count = dy * (x1 - x0);
      let sum = 0;
      for (let y = y0; y < y1; y += 1) {
        const rowSrc = y * width;
        for (let x = x0; x < x1; x += 1) {
          sum += values[rowSrc + x];
        }
      }
      out[rowDst + cx] = count ? Math.floor(sum / count) : 0;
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
