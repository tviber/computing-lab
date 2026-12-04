import { decodeBmp, decodeRawPixels, type Pixel, type PixelMatrix } from "./bmp.ts";
import type { DecodingControls, DecoderChoice, FileVerdict, LabPayload } from "./protocol.ts";

const integer = (value: unknown, fallback: number, min: number, max: number): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback;

export function defaultControls(stageIndex = 1): DecodingControls {
  return {
    table: "ascii",
    shift: 0,
    groupSize: 7,
    bitOrder: "msb",
    bitOffset: 0,
    width: stageIndex === 3 ? 16 : 8,
    offset: 0,
    channels: "rgb",
    bottomUp: false,
    bitPlane: 7,
    channel: "r",
    extraction: false,
  };
}

export function normalizeControls(raw: unknown, stageIndex = 1): DecodingControls {
  const base = defaultControls(stageIndex);
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<DecodingControls>;
  const groupSize =
    value.groupSize === 5 || value.groupSize === 6 || value.groupSize === 7 || value.groupSize === 8
      ? value.groupSize
      : base.groupSize;
  return {
    table: value.table === "shifted" ? "shifted" : "ascii",
    shift: integer(value.shift, base.shift, -26, 26),
    groupSize,
    bitOrder: value.bitOrder === "lsb" || value.bitOrder === "msb" ? value.bitOrder : base.bitOrder,
    bitOffset: integer(value.bitOffset, 0, 0, 7),
    width: integer(value.width, base.width, 1, 32),
    offset: integer(value.offset, base.offset, 0, 96),
    channels: value.channels === "rgb" || value.channels === "bgr" ? value.channels : base.channels,
    bottomUp: typeof value.bottomUp === "boolean" ? value.bottomUp : base.bottomUp,
    bitPlane: integer(value.bitPlane, 7, 0, 7),
    channel: value.channel === "g" || value.channel === "b" ? value.channel : "r",
    extraction: value.extraction === true,
  };
}

const visibleChar = (code: number) => (code >= 32 && code <= 126 ? String.fromCharCode(code) : "·");

export function decodeManual(
  payload: LabPayload,
  raw: unknown,
): { text: string } | { pixels: PixelMatrix } | null {
  const controls = normalizeControls(raw);
  if (payload.kind === "codes") {
    const offset = controls.shift + (controls.table === "shifted" ? 1 : 0);
    return { text: payload.codes.map((code) => visibleChar(code + offset)).join("") };
  }
  if (payload.kind === "bits") {
    const bits = payload.groups.join("").slice(controls.bitOffset);
    let text = "";
    for (let i = 0; i + controls.groupSize <= bits.length; i += controls.groupSize) {
      const group = bits.slice(i, i + controls.groupSize);
      const ordered = controls.bitOrder === "lsb" ? [...group].reverse().join("") : group;
      text += visibleChar(Number.parseInt(ordered, 2) + controls.shift);
    }
    return { text };
  }
  if (payload.kind === "bmp") {
    const offset = Math.min(controls.offset, payload.bytes.length);
    const stride = Math.ceil((controls.width * 3) / 4) * 4;
    const height = Math.min(64, Math.max(1, Math.ceil((payload.bytes.length - offset) / stride)));
    const pixels: PixelMatrix = Array.from({ length: height }, (_, y) =>
      Array.from({ length: controls.width }, (_, x) => {
        const i = offset + y * stride + x * 3;
        const a = payload.bytes[i] ?? 0;
        const b = payload.bytes[i + 1] ?? 0;
        const c = payload.bytes[i + 2] ?? 0;
        return controls.channels === "bgr" ? [c, b, a] : [a, b, c];
      }),
    );
    return { pixels: controls.bottomUp ? pixels.reverse() : pixels };
  }
  return null;
}

export function bitPlanePixels(
  bytes: readonly number[],
  bitPlane: number,
  channel: "r" | "g" | "b",
): PixelMatrix {
  const controls = normalizeControls({ bitPlane, channel });
  const c = { r: 0, g: 1, b: 2 }[controls.channel];
  return decodeBmp(bytes).map((row) =>
    row.map((pixel) => {
      const value = ((pixel[c] >>> controls.bitPlane) & 1) * 255;
      return [value, value, value];
    }),
  );
}

export const AUDIO_SAMPLE_RATE = 8000;

export function audioSamples(bytes: readonly number[]): number[] {
  const len = Math.min(bytes.length, AUDIO_SAMPLE_RATE * 4);
  const out = new Array<number>(len);
  for (let i = 0; i < len; i += 1) {
    const raw = bytes[i];
    const b = Number.isFinite(raw) ? Math.min(255, Math.max(0, Math.round(raw))) : 128;
    out[i] = (b - 128) / 512;
  }
  return out;
}
export function audioFingerprint(bytes: readonly number[]): number[] {
  let hash = 2166136261;
  for (let i = 0; i < bytes.length; i += 1) hash = Math.imul(hash ^ bytes[i], 16777619) >>> 0;
  return [bytes.length, hash];
}

export function melodyBytes(notes: readonly number[]): number[] {
  const noteCount = notes.length;
  const out = new Array<number>(noteCount * AUDIO_SAMPLE_RATE);
  const tailStart = AUDIO_SAMPLE_RATE - 200;
  for (let n = 0; n < noteCount; n += 1) {
    const period = Math.max(4, Math.round(AUDIO_SAMPLE_RATE / notes[n]));
    const invPeriod = 1 / period;
    const base = n * AUDIO_SAMPLE_RATE;
    for (let i = 0; i < tailStart; i += 1) {
      const phase = (i % period) * invPeriod;
      const triangle = 1 - 4 * Math.abs(phase - 0.5);
      const env = i < 160 ? i : AUDIO_SAMPLE_RATE - i < 160 ? AUDIO_SAMPLE_RATE - i : 160;
      out[base + i] = 128 + Math.trunc((triangle * 72 * env) / 160);
    }
    for (let i = tailStart; i < AUDIO_SAMPLE_RATE; i += 1) {
      out[base + i] = 128;
    }
  }
  return out;
}
export function decodeFile(bytes: readonly number[], decoder: DecoderChoice): FileVerdict {
  if (decoder === "audio") return { decoder, fingerprint: audioFingerprint(bytes) };
  if (decoder === "text") return { decoder, text: bytes.slice(0, 200).map(visibleChar).join("") };
  const padded = Array.from({ length: 192 }, (_, i) => integer(bytes[i], 0, 0, 255));
  return { decoder, pixels: decodeRawPixels(padded, 8, 8) };
}

export type RepairFault = "offset" | "channels" | "height";

export function repairFaultPixels(bytes: readonly number[], fault: RepairFault): PixelMatrix {
  const good = decodeBmp(bytes);
  if (fault === "channels") return good.map((row) => row.map(([r, g, b]) => [b, g, r]));
  if (fault === "height") return [...good].reverse();
  const width = good[0]?.length ?? 1;
  const height = good.length;
  const stride = Math.ceil((width * 3) / 4) * 4;
  const pixels: PixelMatrix = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      const i = 54 + y * stride + x * 3;
      return [bytes[i + 2] ?? 0, bytes[i + 1] ?? 0, bytes[i] ?? 0] as Pixel;
    }),
  );
  return pixels.reverse();
}
