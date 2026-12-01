import { describe, expect, it } from "vitest";
import { encodeBmp } from "./bmp.ts";
import {
  bmpPixelByteOffsets,
  bmpPixelGroups,
  bitStreamView,
  codeByteRows,
  hiddenTextAtChannel,
  lsbByteForPixels,
  readLittleEndian32,
} from "./byteMicroscope.ts";
import type { PixelMatrix } from "./bmp.ts";

const pixels: PixelMatrix = [
  [
    [10, 20, 30],
    [40, 50, 60],
  ],
  [
    [70, 80, 90],
    [100, 110, 120],
  ],
];

describe("byte microscope", () => {
  it("shows every little-endian step instead of asking for mental hex", () => {
    const readout = readLittleEndian32([62, 1, 0, 0], 0);
    expect(readout.unsigned).toBe(318);
    expect(readout.steps.map((step) => `${step.byte}×${step.multiplier}`)).toEqual([
      "62×1",
      "1×256",
      "0×65536",
      "0×16777216",
    ]);
    expect(readout.signed).toBe(318);
    expect(readout.negative).toBe(false);
  });

  it("reads a negative BMP height as a signed little-endian integer", () => {
    const readout = readLittleEndian32([246, 255, 255, 255], 0);
    expect(readout.unsigned).toBe(0xfffffff6);
    expect(readout.signed).toBe(-10);
    expect(readout.negative).toBe(true);
  });

  it("maps a visible top row to the stored bottom row of a bottom-up BMP", () => {
    const bytes = encodeBmp(pixels);
    expect(bmpPixelByteOffsets(bytes, 0)).toEqual([54 + 8, 54 + 9, 54 + 10]);
    expect(bmpPixelByteOffsets(bytes, 2)).toEqual([54, 54 + 1, 54 + 2]);
  });

  it("keeps stored B,G,R order and the decoded R,G,B values in sync", () => {
    const bytes = encodeBmp(pixels, { pixelOffset: 58, paddingBytes: [1, 2, 3, 4] });
    const groups = bmpPixelGroups(bytes, 2, 2);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      pixelIndex: 2,
      x: 0,
      y: 1,
      stored: [90, 80, 70],
      rgb: [70, 80, 90],
      offsets: [58, 59, 60],
    });
  });

  it("assembles a hidden byte from eight pixels' selected channel LSBs", () => {
    const carrier: PixelMatrix = [
      Array.from({ length: 8 }, (_, index) => [Number.parseInt("01001000"[index], 2), 0, 0]),
    ];
    expect(lsbByteForPixels(carrier, 0, 0)).toMatchObject({
      bitString: "01001000",
      value: 72,
      char: "H",
      printable: true,
    });
  });

  it("reads the length-prefixed hidden text from one channel", () => {
    const text = "HELLO WORLD";
    const codes = [text.length, ...[...text].map((char) => char.charCodeAt(0))];
    const bits = codes.map((code) => code.toString(2).padStart(8, "0")).join("");
    const carrier: PixelMatrix = [
      Array.from({ length: bits.length }, (_, index) => [
        Number(bits[index]),
        index & 1,
        (index >> 1) & 1,
      ]),
    ];
    expect(hiddenTextAtChannel(carrier, 0)).toBe(text);
    expect(hiddenTextAtChannel(carrier, 1)).toBeNull();
  });

  it("groups a bit stream with the current offset, width and order", () => {
    const view = bitStreamView(
      { kind: "bits", groups: ["0101001000"] },
      { bitOffset: 2, groupSize: 5, bitOrder: "lsb", shift: 0 },
    );
    expect(view.skipped).toBe("01");
    expect(view.groups.map((group) => group.orderedBits)).toEqual(["10010"]);
    expect(view.groups.map((group) => group.value)).toEqual([18]);
  });

  it("labels shifted cipher bytes and reserves a dot for non-text codes", () => {
    expect(codeByteRows([64, 65, 66], { shift: 6, table: "ascii" })).toMatchObject([
      { raw: 64, shifted: 70, char: "F" },
      { raw: 65, shifted: 71, char: "G" },
      { raw: 66, shifted: 72, char: "H" },
    ]);
    expect(codeByteRows([236], { shift: 0, table: "ascii" })[0]).toMatchObject({
      char: "·",
      printable: false,
    });
  });
});
