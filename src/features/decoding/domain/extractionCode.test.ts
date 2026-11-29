import { describe, expect, it } from "vitest";
import {
  buildExtractionCode,
  EXTRACTION_CHANNELS,
  extractionChannelFromCode,
} from "./extractionCode.ts";
import { getDecodingStage } from "./stages.ts";

describe("stage-5 extraction code slot", () => {
  it("offers exactly the three RGB channel chips", () => {
    expect(EXTRACTION_CHANNELS.map(({ index, label }) => [index, label])).toEqual([
      [0, "R"],
      [1, "G"],
      [2, "B"],
    ]);
  });

  it("builds readable Python and roundtrips each channel chip", () => {
    for (const { index } of EXTRACTION_CHANNELS) {
      const code = buildExtractionCode(index);
      expect(code).toContain(`pixel[${index}] & 1`);
      expect(code).not.toContain("int.from_bytes");
      expect(extractionChannelFromCode(code)).toBe(index);
    }
  });

  it("rejects hand-edited code instead of guessing a chip", () => {
    expect(
      extractionChannelFromCode(`${buildExtractionCode(1)}# changed by the learner\n`),
    ).toBeNull();
    expect(extractionChannelFromCode("return pixel[9] & 1")).toBeNull();
  });

  it("uses the shared template for the stage starter variants", () => {
    const stage = getDecodingStage(5)!;
    expect(stage.starterCode).toBe(buildExtractionCode(0));
    expect(stage.starterVariants).toEqual(
      [0, 1, 2].map((channel) => buildExtractionCode(channel as 0 | 1 | 2)),
    );
  });
});
