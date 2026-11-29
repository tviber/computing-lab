/** Seeded E-01 evidence is rebuilt identically by the showcase and server. */
import { decodeBmp, encodeBmp, encodeRawPixels, type Pixel, type PixelMatrix } from "./bmp.ts";
import { bytesToBitGroups, decodeText, encodeText, SENTENCES, WORDS } from "./encoding.ts";
import { audioFingerprint, melodyBytes } from "./forensics.ts";
import { makeRng } from "./rng.ts";
import { CAT_PALETTES, catPixels, SPRITE_SIZE } from "./sprites.ts";
import type { LabPayload } from "./protocol.ts";
import type { DecodingStageDef } from "./stages.ts";
import type { Expected } from "./verify.ts";

export type GeneratedPayload = { payload: LabPayload; expected: Expected };
const pick = <T>(rng: () => number, items: readonly T[]): T =>
  items[Math.floor(rng() * items.length)];
function shuffle<T>(rng: () => number, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** First byte is the length; following R-channel LSB bytes hold ASCII text. */
export function extractChannelMessage(pixels: PixelMatrix): string {
  const flat = pixels.flat();
  const codes: number[] = [];
  for (let i = 0; i + 7 < flat.length; i += 8) {
    let value = 0;
    for (let bit = 0; bit < 8; bit += 1) value = value * 2 + (flat[i + bit][0] & 1);
    codes.push(value);
  }
  const length = Math.min(codes[0] ?? 0, 100, codes.length - 1);
  return decodeText(codes.slice(1, length + 1));
}

const GLYPHS: Record<string, string[]> = {
  A: ["010", "101", "111", "101", "101"],
  B: ["110", "101", "110", "101", "110"],
  E: ["111", "100", "110", "100", "111"],
  H: ["101", "101", "111", "101", "101"],
  L: ["100", "100", "100", "100", "111"],
  N: ["101", "111", "111", "111", "101"],
  O: ["111", "101", "101", "101", "111"],
  R: ["110", "101", "110", "101", "101"],
  S: ["111", "100", "111", "001", "111"],
  T: ["111", "010", "010", "010", "010"],
  U: ["101", "101", "101", "101", "111"],
  W: ["101", "101", "111", "111", "101"],
  2: ["111", "001", "111", "100", "111"],
  4: ["101", "101", "111", "001", "001"],
  7: ["111", "001", "010", "010", "010"],
  9: ["111", "101", "111", "001", "111"],
};
export const EVIDENCE_MESSAGES = [
  "NORTH LAB 2",
  "EAST LAB 4",
  "WEST LAB 7",
  "SOUTH LAB 9",
] as const;

/** Visible lettering and a compact byte stream share the same true LSB plane. */
export function makeHiddenCat(pixels: PixelMatrix, message: string): PixelMatrix {
  const carrier: PixelMatrix = pixels.flatMap((row) =>
    Array.from({ length: 6 }, () =>
      row.flatMap((pixel) => Array.from({ length: 6 }, () => pixel.map((c) => c & 254) as Pixel)),
    ),
  );
  const flat = carrier.flat();
  const codes = [message.length, ...encodeText(message)];
  for (let i = 0; i < codes.length * 8; i += 1)
    flat[i][0] |= (codes[Math.floor(i / 8)] >>> (7 - (i % 8))) & 1;
  const lines = message.split(" ");
  lines.forEach((line, lineIndex) => {
    const startX = Math.floor((48 - (line.length * 4 - 1)) / 2);
    [...line].forEach((char, charIndex) => {
      (GLYPHS[char] ?? []).forEach((row, y) =>
        [...row].forEach((bit, x) => {
          if (bit === "1") carrier[17 + lineIndex * 7 + y][startX + charIndex * 4 + x][0] |= 1;
        }),
      );
    });
  });
  return carrier;
}

export function generatePayload(stage: DecodingStageDef, seed: number): GeneratedPayload {
  const rng = makeRng(seed);
  switch (stage.kind) {
    case "codes": {
      const text = pick(rng, WORDS);
      return { payload: { kind: "codes", codes: encodeText(text) }, expected: { text } };
    }
    case "bits": {
      const text = pick(rng, SENTENCES);
      return {
        payload: { kind: "bits", groups: bytesToBitGroups(encodeText(text)) },
        expected: { text },
      };
    }
    case "bmp": {
      const pixels = catPixels(pick(rng, CAT_PALETTES));
      return {
        payload: { kind: "bmp", bytes: encodeBmp(pixels), width: SPRITE_SIZE, height: SPRITE_SIZE },
        expected: { pixels },
      };
    }
    case "bmp-script": {
      const text = pick(rng, EVIDENCE_MESSAGES);
      const pixels = makeHiddenCat(catPixels(pick(rng, CAT_PALETTES)), text);
      return {
        payload: { kind: "bmp", bytes: encodeBmp(pixels), width: 48, height: 48 },
        expected: { text },
      };
    }
    case "files": {
      const text = pick(rng, SENTENCES);
      const pixels = catPixels(pick(rng, CAT_PALETTES));
      const tonic = pick(rng, [220, 247, 262]);
      const audio = melodyBytes([tonic, tonic * 1.25, tonic * 1.5, tonic * 2]);
      const entries = shuffle(rng, [
        {
          bytes: encodeText(text),
          verdict: { decoder: "text" as const, text },
        },
        {
          bytes: encodeRawPixels(pixels),
          verdict: { decoder: "image" as const, pixels },
        },
        {
          bytes: audio,
          verdict: { decoder: "audio" as const, fingerprint: audioFingerprint(audio) },
        },
      ]);
      return {
        payload: {
          kind: "files",
          files: entries.map((entry, i) => ({
            id: `E-01-${String.fromCharCode(65 + i)}`,
            meta: `无扩展名 · ${entry.bytes.length} 字节 · 扇区 ${String(i + 4).padStart(2, "0")}`,
            bytes: entry.bytes,
          })),
        },
        expected: { verdicts: entries.map((entry) => entry.verdict) },
      };
    }
    case "repair": {
      const cat = catPixels(pick(rng, CAT_PALETTES));
      const padded = cat.map((row) => row.slice(0, 7));
      const images = [padded, cat, cat.map((row) => row.map((pixel) => [...pixel] as Pixel))];
      const samples = images.map((pixels, i) => ({
        id: ["padding", "channels", "height"][i],
        bytes: encodeBmp(pixels, { topDown: i === 2 }),
        width: pixels[0].length,
        height: pixels.length,
      }));
      return { payload: { kind: "repair", samples }, expected: { images } };
    }
  }
}
export function hiddenMessageOf(bytes: number[]): string {
  return extractChannelMessage(decodeBmp(bytes));
}
export function runData(payload: LabPayload): unknown {
  switch (payload.kind) {
    case "codes":
      return [...payload.codes];
    case "bits":
      return payload.groups.map((group) => [...group]);
    case "bmp":
      return [...payload.bytes];
    case "repair":
      return payload.samples.map((sample) => [...sample.bytes]);
    case "files":
      return null;
  }
}
