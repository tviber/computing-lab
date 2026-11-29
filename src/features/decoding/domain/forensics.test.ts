import { describe, expect, it } from "vitest";
import { decodeBmp, encodeBmp, type PixelMatrix } from "./bmp.ts";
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
import { extractChannelMessage, generatePayload } from "./payload.ts";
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
    ).toMatchObject({ width: 11, offset: 0, shift: 26, bitPlane: 0, channel: "r" });
    const { payload } = generated(3);
    const output = decodeManual(payload, { width: -4, offset: NaN });
    expect(output && "pixels" in output && output.pixels[0].length).toBe(1);
  });
  it("makes the correct text emerge only after the rule is aligned", () => {
    for (const stageIndex of [1, 2]) {
      const { payload, expected } = generated(stageIndex);
      expect(decodeManual(payload, defaultControls(stageIndex))).not.toEqual(expected);
      expect(
        decodeManual(payload, { ...defaultControls(stageIndex), shift: 0, groupSize: 8 }),
      ).toEqual(expected);
    }
  });
  it("rebuilds the cat on each width setting without changing the bytes", () => {
    const { payload, expected } = generated(3);
    const before = structuredClone(payload);
    expect(decodeManual(payload, defaultControls(3))).not.toEqual(expected);
    expect(decodeManual(payload, { ...defaultControls(3), width: 8 })).toEqual(expected);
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
          { ...defaultControls(3), width, bottomUp: !topDown },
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
  it("hides the complete message in the red lowest bits with visible glyphs", () => {
    const { payload, expected } = generated(5);
    const data = payload as Extract<LabPayload, { kind: "bmp" }>;
    const pixels = decodeBmp(data.bytes);
    expect(extractChannelMessage(pixels)).toBe((expected as { text: string }).text);
    expect(
      bitPlanePixels(data.bytes, 0, "r")
        .slice(17, 36)
        .flat()
        .some(([r]) => r === 255),
    ).toBe(true);
    expect(
      bitPlanePixels(data.bytes, 0, "g")
        .flat()
        .every(([r]) => r === 0),
    ).toBe(true);
    // Only one bit changes the underlying color; the recovered cat remains intact.
    expect(pixels.flat().every(([r, g, b]) => r >= 0 && g % 2 === 0 && b % 2 === 0)).toBe(true);
  });
  it("roundtrips padding and negative-height BMPs and diagnoses three real faults", () => {
    const { payload, expected } = generated(6);
    const samples = (payload as Extract<LabPayload, { kind: "repair" }>).samples;
    const wanted = (expected as { images: PixelMatrix[] }).images;
    expect(samples.map((sample) => decodeBmp(sample.bytes))).toEqual(wanted);
    const images = samples.map((sample) =>
      repairFaultPixels(sample.bytes, sample.id as "padding" | "channels" | "height"),
    );
    expect(sanitizeImages(images)).not.toBeNull();
    const faults = verifyArtifact(getDecodingStage(6)!, { images }, expected);
    expect(faults.map((part) => part.ok)).toEqual([false, false, false]);
    expect(faults[0].detail).toContain("padding");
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
    expect(parts.every((part) => !part.detail?.includes("padding"))).toBe(true);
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
