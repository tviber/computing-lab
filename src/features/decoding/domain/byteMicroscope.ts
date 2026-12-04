import { BMP_FIELD_OFFSETS, BMP_PROFILE, readBmpPixelOffset, type PixelMatrix } from "./bmp.ts";
import type { DecodingControls, LabPayload } from "./protocol.ts";

export type LittleEndianStep = Readonly<{
  byte: number;
  multiplier: number;
  product: number;
}>;

export type LittleEndianReadout = Readonly<{
  offset: number;
  bytes: readonly number[];
  steps: readonly LittleEndianStep[];
  unsigned: number;
  signed: number;
  negative: boolean;
}>;

export type BmpHeaderReadout = Readonly<{
  signature: string | null;
  pixelOffset: LittleEndianReadout;
  width: LittleEndianReadout;
  height: LittleEndianReadout;
  pixelStart: number;
}>;

export type BitGroup = Readonly<{
  index: number;
  startBit: number;
  endBit: number;
  bits: string;
  orderedBits: string;
  value: number;
  code: number;
  char: string;
  printable: boolean;
  space: boolean;
}>;

export type BitStreamView = Readonly<{
  stream: string;
  skipped: string;
  groups: readonly BitGroup[];
}>;

export type CodeByteRow = Readonly<{
  index: number;
  raw: number;
  shifted: number;
  char: string;
  printable: boolean;
  space: boolean;
}>;

export type PixelByteGroup = Readonly<{
  pixelIndex: number;
  x: number;
  y: number;

  stored: readonly [number, number, number];
  offsets: readonly [number, number, number];
  rgb: readonly [number, number, number];
}>;

export type LsbByteReadout = Readonly<{
  bits: readonly number[];
  bitString: string;
  value: number;
  char: string;
  printable: boolean;
}>;

const clampByte = (value: number | undefined): number =>
  Number.isFinite(value) ? Math.min(255, Math.max(0, Math.round(value!))) : 0;

function readU32LE(bytes: readonly number[], offset: number): number {
  return (
    clampByte(bytes[offset]) +
    clampByte(bytes[offset + 1]) * 256 +
    clampByte(bytes[offset + 2]) * 65536 +
    clampByte(bytes[offset + 3]) * 16777216
  );
}

function asciiChar(code: number): string {
  return code >= 32 && code <= 126 ? String.fromCharCode(code) : "·";
}

export function isPrintableAscii(code: number): boolean {
  return code >= 32 && code <= 126;
}

export function readLittleEndian32(bytes: readonly number[], offset: number): LittleEndianReadout {
  const b0 = clampByte(bytes[offset]);
  const b1 = clampByte(bytes[offset + 1]);
  const b2 = clampByte(bytes[offset + 2]);
  const b3 = clampByte(bytes[offset + 3]);
  const raw = [b0, b1, b2, b3];
  const steps: LittleEndianStep[] = [
    { byte: b0, multiplier: 1, product: b0 },
    { byte: b1, multiplier: 256, product: b1 * 256 },
    { byte: b2, multiplier: 65536, product: b2 * 65536 },
    { byte: b3, multiplier: 16777216, product: b3 * 16777216 },
  ];
  const unsigned = b0 + b1 * 256 + b2 * 65536 + b3 * 16777216;
  const signed = unsigned > 0x7fffffff ? unsigned - 0x100000000 : unsigned;
  return {
    offset,
    bytes: raw,
    steps,
    unsigned,
    signed,
    negative: signed < 0,
  };
}

export function littleEndianFormula(readout: LittleEndianReadout): string {
  return readout.steps
    .map((step) => (step.multiplier === 1 ? String(step.byte) : `${step.byte}×${step.multiplier}`))
    .join(" + ");
}

export function readBmpHeader(bytes: readonly number[]): BmpHeaderReadout {
  const signature =
    bytes[0] === 66 && bytes[1] === 77
      ? "BM"
      : bytes.length >= 2
        ? `${String.fromCharCode(clampByte(bytes[0]))}${String.fromCharCode(clampByte(bytes[1]))}`
        : null;
  return {
    signature,
    pixelOffset: readLittleEndian32(bytes, BMP_FIELD_OFFSETS.pixelOffset),
    width: readLittleEndian32(bytes, BMP_FIELD_OFFSETS.width),
    height: readLittleEndian32(bytes, BMP_FIELD_OFFSETS.height),
    pixelStart: readBmpPixelOffset(bytes),
  };
}

export function bmpStride(width: number): number {
  return Math.ceil((Math.max(1, width) * BMP_PROFILE.bytesPerPixel) / 4) * 4;
}

export function bmpPixelByteOffsets(
  bytes: readonly number[],
  pixelIndex: number,
): readonly [number, number, number] | null {
  const width = readU32LE(bytes, BMP_FIELD_OFFSETS.width);
  const rawH = readU32LE(bytes, BMP_FIELD_OFFSETS.height);
  const signedHeight = rawH > 0x7fffffff ? rawH - 0x100000000 : rawH;
  const height = Math.abs(signedHeight);
  const start = readBmpPixelOffset(bytes);
  if (width < 1 || height < 1 || pixelIndex < 0 || pixelIndex >= width * height) return null;
  const x = pixelIndex % width;
  const y = Math.floor(pixelIndex / width);
  const storedRow = signedHeight > 0 ? height - 1 - y : y;
  const base = start + storedRow * bmpStride(width) + x * BMP_PROFILE.bytesPerPixel;
  return [base, base + 1, base + 2];
}

export function bmpPixelGroups(
  bytes: readonly number[],
  startPixel: number,
  count = 8,
): PixelByteGroup[] {
  if (bytes.length < 26 || bytes[0] !== 66 || bytes[1] !== 77) return [];
  const width = readU32LE(bytes, BMP_FIELD_OFFSETS.width);
  const rawH = readU32LE(bytes, BMP_FIELD_OFFSETS.height);
  const signedHeight = rawH > 0x7fffffff ? rawH - 0x100000000 : rawH;
  const height = Math.abs(signedHeight);
  if (width < 1 || height < 1) return [];

  const start = readBmpPixelOffset(bytes);
  const stride = bmpStride(width);
  const total = width * height;
  const groups: PixelByteGroup[] = [];

  for (let step = 0; step < count; step += 1) {
    const pixelIndex = startPixel + step;
    if (pixelIndex < 0 || pixelIndex >= total) continue;
    const x = pixelIndex % width;
    const y = Math.floor(pixelIndex / width);
    const storedRow = signedHeight > 0 ? height - 1 - y : y;
    const base = start + storedRow * stride + x * BMP_PROFILE.bytesPerPixel;
    const b = clampByte(bytes[base]);
    const g = clampByte(bytes[base + 1]);
    const r = clampByte(bytes[base + 2]);
    groups.push({
      pixelIndex,
      x,
      y,
      stored: [b, g, r],
      offsets: [base, base + 1, base + 2],
      rgb: [r, g, b],
    });
  }
  return groups;
}

export function lsbByteForPixels(
  pixels: PixelMatrix,
  startPixel: number,
  channel: 0 | 1 | 2,
): LsbByteReadout {
  const height = pixels.length;
  const width = pixels[0]?.length ?? 0;
  const bits = new Array<number>(8);
  let value = 0;
  let bitString = "";
  for (let step = 0; step < 8; step += 1) {
    const idx = startPixel + step;
    const row = width > 0 ? Math.floor(idx / width) : -1;
    const col = width > 0 ? idx - row * width : -1;
    const px = row >= 0 && row < height ? pixels[row]?.[col] : undefined;
    const bit = (px?.[channel] ?? 0) & 1;
    bits[step] = bit;
    value = value * 2 + bit;
    bitString += String(bit);
  }
  return {
    bits,
    bitString,
    value,
    char: asciiChar(value),
    printable: isPrintableAscii(value),
  };
}

export function hiddenTextAtChannel(pixels: PixelMatrix, channel: 0 | 1 | 2): string | null {
  const height = pixels.length;
  const width = pixels[0]?.length ?? 0;
  if (height === 0 || width === 0) return null;
  const totalPixels = height * width;
  const groupCount = Math.floor(totalPixels / 8);
  const readGroup = (group: number): number => {
    let value = 0;
    const start = group * 8;
    for (let bit = 0; bit < 8; bit += 1) {
      const idx = start + bit;
      const row = Math.floor(idx / width);
      const col = idx - row * width;
      value = value * 2 + (pixels[row][col][channel] & 1);
    }
    return value;
  };
  const length = groupCount > 0 ? readGroup(0) : 0;
  if (length < 6 || length > 100 || length >= groupCount) return null;
  let text = "";
  for (let index = 0; index < length; index += 1) {
    const code = readGroup(index + 1);
    if (!isPrintableAscii(code)) return null;
    text += String.fromCharCode(code);
  }
  return /^[A-Z0-9 ]+$/.test(text) && text.includes(" ") ? text : null;
}

export function codeByteRows(
  codes: readonly number[],
  controls: Pick<DecodingControls, "shift" | "table">,
  limit = 8,
): CodeByteRow[] {
  const shift = controls.shift + (controls.table === "shifted" ? 1 : 0);
  const count = Math.min(codes.length, Math.max(0, limit));
  const rows = new Array<CodeByteRow>(count);
  for (let index = 0; index < count; index += 1) {
    const raw = codes[index];
    const shifted = raw + shift;
    rows[index] = {
      index,
      raw,
      shifted,
      char: asciiChar(shifted),
      printable: isPrintableAscii(shifted),
      space: shifted === 32,
    };
  }
  return rows;
}

export function bitStreamView(
  payload: Extract<LabPayload, { kind: "bits" }>,
  controls: Pick<DecodingControls, "bitOffset" | "groupSize" | "bitOrder" | "shift">,
): BitStreamView {
  const stream = payload.groups.join("");
  const skipped = stream.slice(0, controls.bitOffset);
  const body = stream.slice(controls.bitOffset);
  const groups: BitGroup[] = [];
  for (let start = 0; start + controls.groupSize <= body.length; start += controls.groupSize) {
    const bits = body.slice(start, start + controls.groupSize);
    const orderedBits = controls.bitOrder === "lsb" ? [...bits].reverse().join("") : bits;
    const value = Number.parseInt(orderedBits, 2);
    const code = value + controls.shift;
    groups.push({
      index: groups.length,
      startBit: controls.bitOffset + start,
      endBit: controls.bitOffset + start + controls.groupSize,
      bits,
      orderedBits,
      value,
      code,
      char: asciiChar(code),
      printable: isPrintableAscii(code),
      space: code === 32,
    });
  }
  return { stream, skipped, groups };
}

export function cribRows(
  codes: readonly number[],
  controls: Pick<DecodingControls, "shift" | "table">,
): CodeByteRow[] {
  return codeByteRows(codes, controls, 3);
}

export function bmpHeaderRanges(bytes: readonly number[]): {
  start: number;
  end: number;
  label: string;
  tone: "magic" | "offset" | "width" | "height" | "pixels";
}[] {
  const pixelStart = readBmpPixelOffset(bytes);
  const ranges: {
    start: number;
    end: number;
    label: string;
    tone: "magic" | "offset" | "width" | "height" | "pixels";
  }[] = [
    { start: 0, end: 2, label: "魔数 BM", tone: "magic" },
    { start: 10, end: 14, label: "像素起点 Offset", tone: "offset" },
    { start: 18, end: 22, label: "宽度 Width", tone: "width" },
    { start: 22, end: 26, label: "有符号高度 Height", tone: "height" },
  ];
  if (pixelStart >= 0 && pixelStart < bytes.length) {
    ranges.push({
      start: pixelStart,
      end: bytes.length,
      label: "像素数据 B,G,R",
      tone: "pixels",
    });
  }
  return ranges;
}
