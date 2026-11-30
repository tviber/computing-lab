/**
 * The lab uses real uncompressed 24-bit BMP, including row padding and
 * signed heights. The first cat is 8×8; the final repair cases expose these
 * otherwise invisible storage conventions.
 *
 *   format = BMP, compression = none, bitsPerPixel = 24
 *   pixelOffset = header + optional extension, channelOrder = BGR,
 *   rowOrder = bottom-up
 */

export type Pixel = [number, number, number];
/** Rows top-down, each pixel [r, g, b]. */
export type PixelMatrix = Pixel[][];

export const BMP_PROFILE = {
  signature: "BM",
  pixelOffset: 54,
  dibSize: 40,
  bitsPerPixel: 24,
  bytesPerPixel: 3,
  compression: 0,
} as const;

export const BMP_FIELD_OFFSETS = { pixelOffset: 10, width: 18, height: 22 } as const;
/** Extension sizes used by the rescue stage — never the memorable 54. */
export const BMP_EXTENDED_OFFSETS = [58, 62, 66, 70] as const;

export type HeightReadingResult =
  "pick-start" | "picked-width" | "wrong-start" | "enter-height" | "wrong-height" | "correct";

function writeU32(bytes: number[], offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

function byteValue(value: number | undefined): number {
  return Number.isFinite(value) ? Math.min(255, Math.max(0, Math.round(value!))) : 0;
}

function readU32(bytes: readonly number[], offset: number): number {
  return (
    (byteValue(bytes[offset]) | 0) +
    ((byteValue(bytes[offset + 1]) | 0) << 8) +
    ((byteValue(bytes[offset + 2]) | 0) << 16) +
    ((byteValue(bytes[offset + 3]) | 0) << 24)
  );
}

export function readBmpPixelOffset(bytes: readonly number[]): number {
  return readU32(bytes, BMP_FIELD_OFFSETS.pixelOffset);
}

export function checkBmpHeightReading(
  bytes: readonly number[],
  start: number | null,
  answer: string,
): HeightReadingResult {
  if (start === null) return "pick-start";
  if (start === BMP_FIELD_OFFSETS.width) return "picked-width";
  if (start !== BMP_FIELD_OFFSETS.height) return "wrong-start";
  const count = Number(answer);
  if (!/^\d+$/.test(answer.trim()) || !Number.isSafeInteger(count) || count < 1) {
    return "enter-height";
  }
  return count === readU32(bytes, start) ? "correct" : "wrong-height";
}

export function encodeBmp(
  pixels: PixelMatrix,
  options: {
    topDown?: boolean;
    /** Extension padding after the 54-byte header, faithfully written to bytes 10–13. */
    pixelOffset?: number;
    paddingBytes?: readonly number[];
  } = {},
): number[] {
  const height = pixels.length;
  const width = pixels[0]?.length ?? 0;
  if (width === 0 || height === 0) throw new Error("empty pixel matrix");
  const pixelOffset =
    Number.isInteger(options.pixelOffset) && (options.pixelOffset ?? 0) >= BMP_PROFILE.pixelOffset
      ? Math.min(4096, options.pixelOffset!)
      : BMP_PROFILE.pixelOffset;
  const stride = Math.ceil((width * BMP_PROFILE.bytesPerPixel) / 4) * 4;
  const imageSize = stride * height;
  const fileSize = pixelOffset + imageSize;
  const bytes = new Array<number>(fileSize).fill(0);

  // BITMAPFILEHEADER (14 bytes)
  bytes[0] = 66; // 'B'
  bytes[1] = 77; // 'M'
  writeU32(bytes, 2, fileSize);
  writeU32(bytes, BMP_FIELD_OFFSETS.pixelOffset, pixelOffset);

  // BITMAPINFOHEADER (40 bytes)
  writeU32(bytes, 14, BMP_PROFILE.dibSize);
  writeU32(bytes, BMP_FIELD_OFFSETS.width, width);
  writeU32(bytes, BMP_FIELD_OFFSETS.height, options.topDown ? -height : height);
  bytes[26] = 1;
  bytes[28] = BMP_PROFILE.bitsPerPixel;
  writeU32(bytes, 34, imageSize);

  for (let i = BMP_PROFILE.pixelOffset; i < pixelOffset; i += 1) {
    bytes[i] = byteValue(options.paddingBytes?.[i - BMP_PROFILE.pixelOffset]);
  }

  for (let storedY = 0; storedY < height; storedY += 1) {
    const y = options.topDown ? storedY : height - 1 - storedY;
    let i = pixelOffset + storedY * stride;
    for (const [r, g, b] of pixels[y]) {
      bytes[i] = b;
      bytes[i + 1] = g;
      bytes[i + 2] = r;
      i += 3;
    }
  }
  return bytes;
}

/**
 * Reference decoder for the constrained profile — same steps the student is
 * asked to write: read the pixel offset from the header, walk pixels as B,G,R
 * triples in bottom-up order, and present them as top-down [r,g,b] rows.
 */
export function decodeBmp(bytes: readonly number[]): PixelMatrix {
  const width = readU32(bytes, BMP_FIELD_OFFSETS.width);
  const signedHeight = readU32(bytes, BMP_FIELD_OFFSETS.height);
  const height = Math.abs(signedHeight);
  const offset = readBmpPixelOffset(bytes);
  if (width < 1 || width > 64 || height < 1 || height > 4096 || offset < 0) return [];
  const stride = Math.ceil((width * 3) / 4) * 4;
  const pixels: PixelMatrix = [];
  for (let y = 0; y < height; y += 1) {
    const row: Pixel[] = [];
    for (let x = 0; x < width; x += 1) {
      const i = offset + y * stride + x * BMP_PROFILE.bytesPerPixel;
      row.push([byteValue(bytes[i + 2]), byteValue(bytes[i + 1]), byteValue(bytes[i])]);
    }
    pixels.push(row);
  }
  if (signedHeight > 0) pixels.reverse(); // negative height stores rows top-down
  return pixels;
}

/** Raw-pixel variant for stage 4: bytes are R,G,B triples, rows top-down. */
export function encodeRawPixels(pixels: PixelMatrix): number[] {
  const out: number[] = [];
  for (const row of pixels) {
    for (const [r, g, b] of row) {
      out.push(r, g, b);
    }
  }
  return out;
}

export function decodeRawPixels(
  bytes: readonly number[],
  width: number,
  height: number,
): PixelMatrix {
  const pixels: PixelMatrix = [];
  for (let y = 0; y < height; y += 1) {
    const row: Pixel[] = [];
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 3;
      row.push([byteValue(bytes[i]), byteValue(bytes[i + 1]), byteValue(bytes[i + 2])]);
    }
    pixels.push(row);
  }
  return pixels;
}

/** A hovered pixel cell — the inspector's readout coordinates. */
export type PixelHover = { x: number; y: number; rgb: Pixel };

/** Cell-wise difference over the union of both matrices' bounds — missing
 * cells count as different too, so a shrunken matrix can't report 0. */
export function pixelDiffCount(a: PixelMatrix, b: PixelMatrix): number {
  let n = 0;
  const height = Math.max(a.length, b.length);
  const width = Math.max(...a.map((r) => r.length), ...b.map((r) => r.length), 0);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const got = a[y]?.[x];
      const want = b[y]?.[x];
      if (!got || !want || got[0] !== want[0] || got[1] !== want[1] || got[2] !== want[2]) {
        n += 1;
      }
    }
  }
  return n;
}
