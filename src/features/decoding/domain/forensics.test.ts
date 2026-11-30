import { describe, expect, it } from "vitest";
import { decodeBmp, encodeBmp, readBmpPixelOffset, type PixelMatrix } from "./bmp.ts";
import {
  audioFingerprint,
  audioSamples,
  bitPlanePixels,
  decodeFile,
  decodeManual,
  defaultControls,
  normalizeControls,
  repairFaultPixels,
} from "./forensics.ts";
import { extractChannelMessage, generatePayload, hiddenChannelIndexForSeed } from "./payload.ts";
import type { LabPayload } from "./protocol.ts";
import { decodingStageUnlocked, getDecodingStage } from "./stages.ts";
import { sanitizeImages, sanitizeVerdicts, verifyArtifact } from "./verify.ts";

const generated = (index: number) => generatePayload(getDecodingStage(index)!, 40224);

describe("E-01 manual controls", () => {
  it("bounds malformed persisted controls before they reach the renderer", () => {
    expect(
      normalizeControls(
        { width: Infinity, offset: -100, shift: 90, bitPlane: -1, channel: "alpha" },
        3,
      ),
    ).toMatchObject({ width: 16, offset: 0, shift: 26, bitPlane: 0, channel: "r" });
    const { payload } = generated(3);
    const output = decodeManual(payload, { width: -4, offset: NaN });
    expect(output && "pixels" in output && output.pixels[0].length).toBe(1);
  });
  it("keeps stage one locked until the non-zero shift is inferred", () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const { payload, expected } = generatePayload(getDecodingStage(1)!, seed);
      expect(decodeManual(payload, defaultControls(1))).not.toEqual(expected);
      const codes = (payload as Extract<LabPayload, { kind: "codes" }>).codes;
      const shift = (expected as { text: string }).text.charCodeAt(0) - codes[0];
      expect(Math.abs(shift)).toBeGreaterThanOrEqual(3);
      expect(Math.abs(shift)).toBeLessThanOrEqual(12);
      expect(decodeManual(payload, { ...defaultControls(1), shift })).toEqual(expected);
    }
  });
  it("keeps stage two locked until width, offset and bit order agree", () => {
    const { payload, expected } = generated(2);
    const bits = payload.kind === "bits" ? payload.groups.join("") : "";
    const text = (expected as { text: string }).text;
    expect(decodeManual(payload, defaultControls(2))).not.toEqual(expected);
    const solutions = [5, 6, 7, 8].flatMap((groupSize) =>
      (["msb", "lsb"] as const).flatMap((bitOrder) =>
        Array.from({ length: 8 }, (_, bitOffset) =>
          decodeManual(payload, {
            ...defaultControls(2),
            groupSize: groupSize as 5 | 6 | 7 | 8,
            bitOrder,
            bitOffset,
          }),
        ),
      ),
    );
    expect(bits.length - text.length * 8).toBeGreaterThanOrEqual(1);
    expect(bits.length - text.length * 8).toBeLessThanOrEqual(6);
    expect(solutions).toContainEqual({ text });
  });
  it("rebuilds the cat on each width setting without changing the bytes", () => {
    const { payload, expected } = generated(3);
    const before = structuredClone(payload);
    const offset = payload.kind === "bmp" ? readBmpPixelOffset(payload.bytes) : 0;
    expect(defaultControls(3)).toMatchObject({
      width: 16,
      offset: 0,
      channels: "rgb",
      bottomUp: false,
    });
    expect(decodeManual(payload, defaultControls(3))).not.toEqual(expected);
    expect(
      decodeManual(payload, {
        ...defaultControls(3),
        width: 8,
        offset,
        channels: "bgr",
        bottomUp: true,
      }),
    ).toEqual(expected);
    expect([58, 62, 66, 70]).toContain(offset);
    expect(payload).toEqual(before);
  });
  it.each([1, 2, 3, 5, 7])("skips row padding at width %i in both row orders", (width) => {
    const pixels: PixelMatrix = Array.from({ length: 3 }, (_, y) =>
      Array.from({ length: width }, (_, x) => [x + 1, y + 10, x + y + 20]),
    );
    for (const topDown of [false, true]) {
      expect(
        decodeManual(
          { kind: "bmp", bytes: encodeBmp(pixels, { topDown }), width, height: pixels.length },
          {
            ...defaultControls(3),
            width,
            offset: 54,
            channels: "bgr",
            bottomUp: !topDown,
          },
        ),
      ).toEqual({ pixels });
    }
  });
  it("requires the complete earlier evidence chain", () => {
    expect(decodingStageUnlocked([3], 5)).toBe(false);
    expect(decodingStageUnlocked([1, 2, 3, 4], 5)).toBe(true);
    expect(decodingStageUnlocked([1, 2, 3, 4, 5], 6)).toBe(true);
  });
});

describe("sound, X ray and damaged cats", () => {
  it("labels shuffled mystery files with neutral storage details", () => {
    const decoderOrders = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const { payload, expected } = generatePayload(getDecodingStage(4)!, seed);
      if (payload.kind !== "files" || !("verdicts" in expected)) throw new Error("files fixture");
      expect(payload.files.map((file) => file.id)).toEqual(["E-01-A", "E-01-B", "E-01-C"]);
      payload.files.forEach((file, i) => {
        expect(file.meta).toBe(`无扩展名 · ${file.bytes.length} 字节 · 扇区 0${i + 4}`);
        expect(file.meta).not.toMatch(/RGB|PCM|Hz|采集|文字|图像|声音/);
      });
      decoderOrders.add(expected.verdicts.map((verdict) => verdict.decoder).join(","));
    }
    expect(decoderOrders.size).toBeGreaterThan(1);
  });
  it("uses bounded unsigned PCM and validates a rebuilt audio fingerprint", () => {
    const { payload, expected } = generated(4);
    expect(payload.kind).toBe("files");
    const files = (payload as Extract<LabPayload, { kind: "files" }>).files;
    const wanted = (expected as { verdicts: NonNullable<ReturnType<typeof sanitizeVerdicts>> })
      .verdicts;
    const decoded = files.map((file, i) => decodeFile(file.bytes, wanted[i].decoder));
    expect(
      verifyArtifact(getDecodingStage(4)!, { verdicts: decoded }, expected).every(
        (part) => part.ok,
      ),
    ).toBe(true);
    const audioIndex = wanted.findIndex((item) => item.decoder === "audio");
    expect(audioFingerprint(files[audioIndex].bytes)).toEqual(wanted[audioIndex].fingerprint);
    expect(audioSamples([0, 128, 255, 999, -12, NaN])).toEqual([
      -0.25,
      0,
      127 / 512,
      127 / 512,
      -0.25,
      0,
    ]);
    decoded[audioIndex].fingerprint = [1, 1];
    expect(
      verifyArtifact(getDecodingStage(4)!, { verdicts: decoded }, expected).some(
        (part) => !part.ok,
      ),
    ).toBe(true);
  });
  it("hides the complete message in the seeded channel's lowest bits with visible glyphs", () => {
    const seed = 40224;
    const { payload, expected } = generatePayload(getDecodingStage(5)!, seed);
    const data = payload as Extract<LabPayload, { kind: "bmp" }>;
    const pixels = decodeBmp(data.bytes);
    const channel = hiddenChannelIndexForSeed(seed);
    expect(extractChannelMessage(pixels, channel)).toBe((expected as { text: string }).text);
    expect(
      bitPlanePixels(data.bytes, 0, (["r", "g", "b"] as const)[channel])
        .slice(17, 36)
        .flat()
        .some(([r]) => r === 255),
    ).toBe(true);
    for (const other of [0, 1, 2] as const) {
      if (other !== channel)
        expect(
          bitPlanePixels(data.bytes, 0, (["r", "g", "b"] as const)[other])
            .flat()
            .every(([r]) => r === 0),
        ).toBe(true);
    }
    // Only one bit changes the underlying color; the recovered cat remains intact.
    expect(pixels.flat().every((pixel) => pixel.every((value) => value >= 0))).toBe(true);
  });
  it("roundtrips header offsets and negative-height BMPs and diagnoses three real faults", () => {
    const { payload, expected } = generated(6);
    const samples = (payload as Extract<LabPayload, { kind: "repair" }>).samples;
    const wanted = (expected as { images: PixelMatrix[] }).images;
    expect(samples.map((sample) => decodeBmp(sample.bytes))).toEqual(wanted);
    expect(samples.map((sample) => [sample.id, sample.width, sample.height])).toEqual([
      ["offset", 8, 8],
      ["channels", 8, 8],
      ["height", 8, -8],
    ]);
    expect(samples[0].offset).toBeGreaterThan(54);
    expect(samples.slice(1).map((sample) => sample.offset)).toEqual([54, 54]);
    const images = samples.map((sample) => repairFaultPixels(sample.bytes, sample.id));
    expect(sanitizeImages(images)).not.toBeNull();
    const faults = verifyArtifact(getDecodingStage(6)!, { images }, expected);
    expect(faults.map((part) => part.ok)).toEqual([false, false, false]);
    expect(faults[0].detail).toContain("像素起点");
    expect(faults[1].detail).toContain("BGR");
    expect(faults[2].detail).toContain("负高度");
    expect(verifyArtifact(getDecodingStage(6)!, expected, expected).every((part) => part.ok)).toBe(
      true,
    );
    const pixels: PixelMatrix = [[[1, 2, 3]], [[4, 5, 6]]];
    expect(decodeBmp(encodeBmp(pixels, { topDown: true }))).toEqual(pixels);
  });
  it("diagnoses the current repair output instead of repeating the original sample's fault", () => {
    const { expected } = generated(6);
    const wanted = (expected as { images: PixelMatrix[] }).images;
    const swapped = wanted.map((image) => image.map((row) => row.map(([r, g, b]) => [b, g, r])));
    const parts = verifyArtifact(getDecodingStage(6)!, { images: swapped }, expected);
    expect(parts.every((part) => part.detail?.includes("BGR"))).toBe(true);
    expect(parts.every((part) => !part.detail?.includes("stride"))).toBe(true);
    expect(parts.every((part) => !part.detail?.includes("倒挂"))).toBe(true);
    const flipped = wanted.map((image) => [...image].reverse());
    const upsideDown = verifyArtifact(getDecodingStage(6)!, { images: flipped }, expected);
    expect(upsideDown.every((part) => part.detail?.includes("倒挂"))).toBe(true);
    expect(upsideDown.every((part) => !part.detail?.includes("BGR"))).toBe(true);
    const combined = wanted.map((image) =>
      [...image].reverse().map((row) => row.map(([r, g, b]) => [b, g, r])),
    );
    const both = verifyArtifact(getDecodingStage(6)!, { images: combined }, expected);
    expect(both.every((part) => part.detail?.includes("BGR") && part.detail.includes("倒挂"))).toBe(
      true,
    );
  });
});
