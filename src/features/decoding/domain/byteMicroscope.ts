/**
 * Byte-level teaching helpers. Everything here stays pure so the microscope
 * can explain little-endian fields, bit grouping and pixel storage without
 * asking the student to do hexadecimal or two's-complement arithmetic by hand.
 */

import {
  BMP_FIELD_OFFSETS,
  BMP_PROFILE,
  decodeBmp,
  readBmpPixelOffset,
  type PixelMatrix,
} from "./bmp.ts";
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
  /** Stored byte order in the file: B, G, R. */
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

function asciiChar(code: number): string {
  return code >= 32 && code <= 126 ? String.fromCharCode(code) : "·";
}

export function isPrintableAscii(code: number): boolean {
  return code >= 32 && code <= 126;
}

export function readLittleEndian32(bytes: readonly number[], offset: number): LittleEndianReadout {
  const raw = Array.from({ length: 4 }, (_, index) => clampByte(bytes[offset + index]));
  const steps = raw.map((byte, index) => {
    const multiplier = 2 ** (8 * index);
    return { byte, multiplier, product: byte * multiplier };
  });
  const unsigned = steps.reduce((sum, step) => sum + step.product, 0);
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

/** Human-readable weighted sum: `58 + 0×256 + 0×65536 + 0×16777216`. */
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

/** Map a decoded (top-down) pixel index back to its three stored file bytes. */
export function bmpPixelByteOffsets(
  bytes: readonly number[],
  pixelIndex: number,
): readonly [number, number, number] | null {
  const header = readBmpHeader(bytes);
  const width = header.width.unsigned;
  const signedHeight = header.height.signed;
  const height = Math.abs(signedHeight);
  const start = header.pixelStart;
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
  const matrix = decodeBmp(bytes);
  const width = matrix[0]?.length ?? 0;
  const total = matrix.length * width;
  const groups: PixelByteGroup[] = [];
  for (let step = 0; step < count; step += 1) {
    const pixelIndex = startPixel + step;
    if (pixelIndex < 0 || pixelIndex >= total) continue;
    const offsets = bmpPixelByteOffsets(bytes, pixelIndex);
    const rgb = matrix[Math.floor(pixelIndex / width)]?.[pixelIndex % width] ?? [0, 0, 0];
    if (!offsets) continue;
    const stored = [
      clampByte(bytes[offsets[0]]),
      clampByte(bytes[offsets[1]]),
      clampByte(bytes[offsets[2]]),
    ] as const;
    groups.push({
      pixelIndex,
      x: pixelIndex % width,
      y: Math.floor(pixelIndex / width),
      stored,
      offsets,
      rgb,
    });
  }
  return groups;
}

export function lsbByteForPixels(
  pixels: PixelMatrix,
  startPixel: number,
  channel: 0 | 1 | 2,
): LsbByteReadout {
  const flat = pixels.flat();
  const bits = Array.from({ length: 8 }, (_, step) => flat[startPixel + step]?.[channel] & 1);
  const value = bits.reduce((sum, bit) => sum * 2 + (bit || 0), 0);
  return {
    bits,
    bitString: bits.map((bit) => (bit === undefined ? "·" : String(bit))).join(""),
    value,
    char: asciiChar(value),
    printable: isPrintableAscii(value),
  };
}

/** Read the length-prefixed uppercase payload hidden in one channel's LSBs. */
export function hiddenTextAtChannel(pixels: PixelMatrix, channel: 0 | 1 | 2): string | null {
  const flat = pixels.flat();
  const groupCount = Math.floor(flat.length / 8);
  const readGroup = (group: number): number => {
    let value = 0;
    const start = group * 8;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value * 2 + (flat[start + bit][channel] & 1);
    }
    return value;
  };
  const length = groupCount > 0 ? readGroup(0) : 0;
  if (length < 6 || length > 100 || length >= groupCount) return null;
  const codes = Array.from({ length }, (_, index) => readGroup(index + 1));
  if (!codes.every(isPrintableAscii)) return null;
  const text = codes.map((code) => String.fromCharCode(code)).join("");
  return /^[A-Z0-9 ]+$/.test(text) && text.includes(" ") ? text : null;
}

export function codeByteRows(
  codes: readonly number[],
  controls: Pick<DecodingControls, "shift" | "table">,
  limit = 8,
): CodeByteRow[] {
  const shift = controls.shift + (controls.table === "shifted" ? 1 : 0);
  return codes.slice(0, Math.max(0, limit)).map((raw, index) => {
    const shifted = raw + shift;
    return {
      index,
      raw,
      shifted,
      char: asciiChar(shifted),
      printable: isPrintableAscii(shifted),
      space: shifted === 32,
    };
  });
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

/**
 * The first three bytes of E-01's cipher note are the visible crib `LAB`.
 * Exposing them as a readout gives students a concrete anchor for the shift.
 */
export function cribRows(
  codes: readonly number[],
  controls: Pick<DecodingControls, "shift" | "table">,
): CodeByteRow[] {
  return codeByteRows(codes, controls, 3);
}

/** Stable byte ranges used by the microscope legend and inspectable headers. */
export function bmpHeaderRanges(bytes: readonly number[]): {
  start: number;
  end: number;
  label: string;
  tone: "magic" | "offset" | "width" | "height" | "pixels";
}[] {
  const header = readBmpHeader(bytes);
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
  if (header.pixelStart >= 0 && header.pixelStart < bytes.length) {
    ranges.push({
      start: header.pixelStart,
      end: bytes.length,
      label: "像素数据 B,G,R",
      tone: "pixels",
    });
  }
  return ranges;
}
