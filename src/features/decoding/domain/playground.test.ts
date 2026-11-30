import { describe, expect, it } from "vitest";
import { bitPlane, dialDecode, readSecret, rescuePhoto, secretCarrier } from "./playground.ts";

describe("decoding playground", () => {
  it("lets a player recover the same cat by matching width, offset, channel and row order", () => {
    const photo = rescuePhoto(2);
    expect(
      dialDecode(photo.bytes, { width: 16, offset: 54, channels: "BGR", bottomUp: true }),
    ).toEqual(photo.pixels);
    expect(
      dialDecode(photo.bytes, { width: 16, offset: 54, channels: "RGB", bottomUp: true }),
    ).not.toEqual(photo.pixels);
  });

  it("hides a UTF-8 message in red LSBs and reveals it only on that bit plane", () => {
    const message = "放学后，操场见。";
    const pixels = secretCarrier(message);
    expect(readSecret(pixels)).toBe(message);
    expect(readSecret(rescuePhoto(4).pixels)).toBeNull();
    expect(
      bitPlane(pixels, 0, 0)
        .flat()
        .some(([value]) => value === 255),
    ).toBe(true);
    expect(() => secretCarrier("字".repeat(34))).toThrow("最多容纳");
  });
});
