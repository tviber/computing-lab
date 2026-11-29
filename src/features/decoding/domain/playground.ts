import { encodeBmp, type Pixel, type PixelMatrix } from "./bmp.ts";
import { catPixels } from "./sprites.ts";

export type DecoderDials = {
  width: number;
  offset: number;
  channels: "RGB" | "BGR" | "gray";
  bottomUp: boolean;
};

function bounded(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? Math.round(value) : min));
}

export function rescuePhoto(scale = 3): { bytes: number[]; pixels: PixelMatrix } {
  const size = bounded(scale, 1, 4);
  const pixels = catPixels().flatMap((row) =>
    Array.from({ length: size }, () =>
      row.flatMap((pixel) => Array.from({ length: size }, () => [...pixel] as Pixel)),
    ),
  );
  return { pixels, bytes: encodeBmp(pixels) };
}

/** Interpret the same bytes with the player's rules; partial pixels are black. */
export function dialDecode(bytes: readonly number[], raw: DecoderDials): PixelMatrix {
  const width = bounded(raw.width, 1, 64);
  const offset = bounded(raw.offset, 0, bytes.length);
  const stride = raw.channels === "gray" ? 1 : 3;
  const count = Math.ceil((bytes.length - offset) / stride);
  const height = Math.min(128, Math.max(1, Math.ceil(count / width)));
  const pixels: PixelMatrix = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      const i = offset + (y * width + x) * stride;
      const a = bytes[i] ?? 0;
      const b = bytes[i + 1] ?? 0;
      const c = bytes[i + 2] ?? 0;
      return raw.channels === "gray" ? [a, a, a] : raw.channels === "BGR" ? [c, b, a] : [a, b, c];
    }),
  );
  return raw.bottomUp ? pixels.reverse() : pixels;
}

const MAGIC = [67, 65, 84, 1];
export const SECRET_MAX_BYTES = 100;

export function secretCarrier(message: string): PixelMatrix {
  const text = new TextEncoder().encode(message);
  if (text.length > SECRET_MAX_BYTES)
    throw new Error("密信最多容纳 100 个 UTF-8 字节，请缩短一点。");
  const pixels = rescuePhoto(4).pixels;
  const bytes = [...MAGIC, text.length, ...text];
  for (let i = 0; i < pixels.length * pixels[0].length; i++) {
    const pixel = pixels[Math.floor(i / pixels[0].length)][i % pixels[0].length];
    const bit = ((bytes[Math.floor(i / 8)] ?? 0) >>> (7 - (i % 8))) & 1;
    pixel[0] = (pixel[0] & 254) | bit;
  }
  return pixels;
}

export function readSecret(pixels: PixelMatrix): string | null {
  const flat = pixels.flat();
  const bytes: number[] = [];
  for (let i = 0; i + 7 < flat.length; i += 8) {
    let n = 0;
    for (let bit = 0; bit < 8; bit++) n = n * 2 + (flat[i + bit][0] & 1);
    bytes.push(n);
  }
  if (!MAGIC.every((value, i) => bytes[i] === value)) return null;
  const length = bytes[4];
  if (length > SECRET_MAX_BYTES || bytes.length < length + 5) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      new Uint8Array(bytes.slice(5, 5 + length)),
    );
  } catch {
    return null;
  }
}

export function bitPlane(pixels: PixelMatrix, bit: number, channel: number): PixelMatrix {
  const safeBit = bounded(bit, 0, 7);
  const safeChannel = bounded(channel, 0, 2);
  return pixels.map((row) =>
    row.map((pixel) => {
      const value = ((pixel[safeChannel] >>> safeBit) & 1) * 255;
      return [value, value, value];
    }),
  );
}
