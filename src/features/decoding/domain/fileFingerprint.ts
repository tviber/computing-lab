/**
 * File fingerprints are deliberately qualitative: length, visible-character
 * share, repeated RGB triples and smooth 8-bit PCM motion. Students read these
 * as evidence, never as a hash or a checksum they must compute.
 */

import type { DecoderChoice, LabFile } from "./protocol.ts";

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
  if (items.length <= limit) return [...items];
  return Array.from({ length: limit }, (_, index) => {
    const at = Math.floor((index / Math.max(1, limit - 1)) * (items.length - 1));
    return items[at];
  });
}

export function fileFingerprint(bytes: readonly number[]): FileFingerprint {
  const length = bytes.length;
  const printable = bytes.filter((byte) => byte >= 32 && byte <= 126).length;
  const spaces = bytes.filter((byte) => byte === 32).length;
  const nearMidpoint = bytes.filter((byte) => Math.abs(byte - 128) <= 24).length;
  let motion = 0;
  for (let index = 1; index < length; index += 1) {
    motion += Math.abs(bytes[index] - bytes[index - 1]);
  }
  const smoothness = length > 1 ? 1 - Math.min(1, motion / Math.max(1, (length - 1) * 96)) : 0;
  const asciiBars = sampleEvenly(bytes, 96).map((byte, index) => ({
    byte,
    code: byte,
    char: byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : "·",
    printable: byte >= 32 && byte <= 126,
    index,
  }));
  const rgbSwatches = sampleEvenly(
    Array.from({ length: Math.floor(bytes.length / 3) }, (_, index) => index),
    40,
  ).map((index) => ({
    r: clampByte(bytes[index * 3]),
    g: clampByte(bytes[index * 3 + 1]),
    b: clampByte(bytes[index * 3 + 2]),
    index,
  }));
  const wave = sampleEvenly(bytes, 96).map((byte) => (clampByte(byte) - 128) / 128);
  return {
    length,
    printableRatio: length > 0 ? printable / length : 0,
    spaceRatio: length > 0 ? spaces / length : 0,
    nearMidpointRatio: length > 0 ? nearMidpoint / length : 0,
    smoothness,
    uniqueBytes: new Set(bytes).size,
    asciiBars,
    rgbSwatches,
    wave,
    hint: hintFromMetrics(length, printable / Math.max(1, length), spaces, nearMidpoint),
  };
}

/**
 * E-01's three files have stable, deliberately different shapes: a short
 * printable sentence, a short repeated-palette image, and 32k smooth samples.
 * Classification stays a read of those shapes, not a hidden answer key.
 */
export function classifyFileBytes(bytes: readonly number[]): DecoderChoice {
  const fingerprint = fileFingerprint(bytes);
  if (bytes.length <= 512 && fingerprint.printableRatio >= 0.92 && fingerprint.spaceRatio > 0) {
    return "text";
  }
  if (bytes.length >= 8_000 && fingerprint.nearMidpointRatio >= 0.1) return "audio";
  return "image";
}

export function hintFor(bytes: readonly number[]): string {
  const printable = bytes.filter((byte) => byte >= 32 && byte <= 126).length;
  const spaces = bytes.filter((byte) => byte === 32).length;
  const nearMidpoint = bytes.filter((byte) => Math.abs(byte - 128) <= 24).length;
  return hintFromMetrics(bytes.length, printable / Math.max(1, bytes.length), spaces, nearMidpoint);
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

export function fileLabel(file: LabFile, index: number): string {
  return `${file.id} · 文件 ${index + 1}`;
}

export function wrongDecoderHint(bytes: readonly number[], chosen: DecoderChoice): string {
  const truth = classifyFileBytes(bytes);
  if (truth === chosen) return hintFor(bytes);
  if (chosen === "audio") {
    return `这段字节按声音播放只是噪声。${hintFor(bytes)}`;
  }
  if (chosen === "text") {
    return `按文字读出来是一串乱码。${hintFor(bytes)}`;
  }
  return `按图像读出来只有噪点。${hintFor(bytes)}`;
}
