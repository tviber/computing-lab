import type { DecoderChoice } from "./protocol.ts";

export type FingerprintProbe = "ascii" | "rgb" | "wave";

export type FileFingerprint = Readonly<{
  length: number;
  printableRatio: number;
  spaceRatio: number;
  nearMidpointRatio: number;
  smoothness: number;
  uniqueBytes: number;
  asciiBars: readonly { byte: number; code: number; char: string; printable: boolean }[];
  rgbSwatches: readonly { r: number; g: number; b: number; index: number }[];
  wave: readonly number[];
  hint: string;
}>;

const clampByte = (value: number | undefined): number =>
  Number.isFinite(value) ? Math.min(255, Math.max(0, Math.round(value!))) : 0;

function sampleEvenly<T>(items: readonly T[], limit: number): T[] {
  const len = items.length;
  if (len <= limit) return [...items];
  const out = new Array<T>(limit);
  const denom = Math.max(1, limit - 1);
  const span = len - 1;
  for (let index = 0; index < limit; index += 1) {
    out[index] = items[Math.floor((index / denom) * span)];
  }
  return out;
}

type BasicByteMetrics = {
  length: number;
  printable: number;
  spaces: number;
  nearMidpoint: number;
};

function scanBasicMetrics(bytes: readonly number[]): BasicByteMetrics {
  const length = bytes.length;
  let printable = 0;
  let spaces = 0;
  let nearMidpoint = 0;
  for (let i = 0; i < length; i += 1) {
    const b = bytes[i];
    if (b >= 32 && b <= 126) {
      printable += 1;
      if (b === 32) spaces += 1;
    }
    if (b >= 104 && b <= 152) nearMidpoint += 1;
  }
  return { length, printable, spaces, nearMidpoint };
}

const SEEN_BYTE_SCRATCH = new Uint8Array(256);

export function fileFingerprint(bytes: readonly number[]): FileFingerprint {
  const length = bytes.length;
  let printable = 0;
  let spaces = 0;
  let nearMidpoint = 0;
  let motion = 0;
  SEEN_BYTE_SCRATCH.fill(0);
  let uniqueBytes = 0;
  let extraUnique: Set<number> | null = null;

  let prev = length > 0 ? bytes[0] : 0;
  for (let i = 0; i < length; i += 1) {
    const b = bytes[i];
    if (b >= 32 && b <= 126) {
      printable += 1;
      if (b === 32) spaces += 1;
    }
    if (b >= 104 && b <= 152) nearMidpoint += 1;
    if (i > 0) {
      const d = b - prev;
      motion += d < 0 ? -d : d;
      prev = b;
    }
    if (b >= 0 && b <= 255 && (b | 0) === b) {
      if (SEEN_BYTE_SCRATCH[b] === 0) {
        SEEN_BYTE_SCRATCH[b] = 1;
        uniqueBytes += 1;
      }
    } else {
      if (!extraUnique) extraUnique = new Set();
      extraUnique.add(b);
    }
  }
  if (extraUnique) uniqueBytes += extraUnique.size;

  const smoothness = length > 1 ? 1 - Math.min(1, motion / Math.max(1, (length - 1) * 96)) : 0;

  const sampled = sampleEvenly(bytes, 96);
  const asciiBars = new Array<{
    byte: number;
    code: number;
    char: string;
    printable: boolean;
    index: number;
  }>(sampled.length);
  const wave = new Array<number>(sampled.length);
  for (let index = 0; index < sampled.length; index += 1) {
    const byte = sampled[index];
    const isPrintable = byte >= 32 && byte <= 126;
    asciiBars[index] = {
      byte,
      code: byte,
      char: isPrintable ? String.fromCharCode(byte) : "·",
      printable: isPrintable,
      index,
    };
    wave[index] = (clampByte(byte) - 128) / 128;
  }

  const totalTriples = Math.floor(length / 3);
  const swatchCount = Math.min(totalTriples, 40);
  const rgbSwatches = new Array<{ r: number; g: number; b: number; index: number }>(swatchCount);
  const swatchDenom = Math.max(1, swatchCount - 1);
  const swatchSpan = Math.max(0, totalTriples - 1);
  for (let i = 0; i < swatchCount; i += 1) {
    const tripleIndex = totalTriples <= 40 ? i : Math.floor((i / swatchDenom) * swatchSpan);
    const base = tripleIndex * 3;
    rgbSwatches[i] = {
      r: clampByte(bytes[base]),
      g: clampByte(bytes[base + 1]),
      b: clampByte(bytes[base + 2]),
      index: tripleIndex,
    };
  }

  return {
    length,
    printableRatio: length > 0 ? printable / length : 0,
    spaceRatio: length > 0 ? spaces / length : 0,
    nearMidpointRatio: length > 0 ? nearMidpoint / length : 0,
    smoothness,
    uniqueBytes,
    asciiBars,
    rgbSwatches,
    wave,
    hint: hintFromMetrics(length, printable / Math.max(1, length), spaces, nearMidpoint),
  };
}

function classifyFromMetrics(m: BasicByteMetrics): DecoderChoice {
  const printableRatio = m.length > 0 ? m.printable / m.length : 0;
  const spaceRatio = m.length > 0 ? m.spaces / m.length : 0;
  const nearMidpointRatio = m.length > 0 ? m.nearMidpoint / m.length : 0;
  if (m.length <= 512 && printableRatio >= 0.92 && spaceRatio > 0) {
    return "text";
  }
  if (m.length >= 8_000 && nearMidpointRatio >= 0.1) return "audio";
  return "image";
}

export function classifyFileBytes(bytes: readonly number[]): DecoderChoice {
  return classifyFromMetrics(scanBasicMetrics(bytes));
}

export function hintFor(bytes: readonly number[]): string {
  const m = scanBasicMetrics(bytes);
  return hintFromMetrics(m.length, m.printable / Math.max(1, m.length), m.spaces, m.nearMidpoint);
}

function hintFromMetrics(
  byteLength: number,
  printableRatio: number,
  spaces: number,
  nearMidpoint: number,
): string {
  const length = byteLength.toLocaleString("en-US");
  if (byteLength <= 512 && printableRatio >= 0.92 && spaces > 0) {
    return `${length} 字节几乎全落在可见字符区，还夹着空格，更像一句文字。`;
  }
  if (byteLength >= 8_000 && nearMidpoint / Math.max(1, byteLength) >= 0.1) {
    return `${length} 字节很长，数值围绕 128 平滑上下摆动，更像 8-bit PCM 声音采样。`;
  }
  return `${length} 字节里有少量颜色值反复出现，按 3 个字节一组更像相邻像素的 RGB。`;
}

export function labelOf(decoder: DecoderChoice): string {
  return decoder === "text" ? "文字 TXT" : decoder === "image" ? "图像 IMG" : "声音 PCM";
}

export function wrongDecoderHint(bytes: readonly number[], chosen: DecoderChoice): string {
  const m = scanBasicMetrics(bytes);
  const truth = classifyFromMetrics(m);
  const hint = hintFromMetrics(
    m.length,
    m.printable / Math.max(1, m.length),
    m.spaces,
    m.nearMidpoint,
  );
  if (truth === chosen) return hint;
  if (chosen === "audio") {
    return `这段字节按声音播放只是噪声。${hint}`;
  }
  if (chosen === "text") {
    return `按文字读出来是一串乱码。${hint}`;
  }
  return `按图像读出来只有噪点。${hint}`;
}
