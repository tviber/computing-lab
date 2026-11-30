import { describe, expect, it } from "vitest";
import { generatePayload } from "./payload.ts";
import { getDecodingStage } from "./stages.ts";
import { classifyFileBytes, hintFor, wrongDecoderHint } from "./fileFingerprint.ts";

const stage = getDecodingStage(4)!;

describe("file fingerprints", () => {
  it("classifies every generated blind-box file without an answer key", () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const payload = generatePayload(stage, seed).payload;
      if (payload.kind !== "files") throw new Error("missing files payload");
      const labels = payload.files.map((file) => classifyFileBytes(file.bytes));
      expect([...labels].sort()).toEqual(["audio", "image", "text"]);
    }
  });

  it("describes length and motion in plain language", () => {
    const payload = generatePayload(stage, 7).payload;
    if (payload.kind !== "files") throw new Error("missing files payload");
    const audio = payload.files.find((file) => classifyFileBytes(file.bytes) === "audio")!;
    expect(hintFor(audio.bytes)).toContain("32,000 字节");
    expect(hintFor(audio.bytes)).toContain("128");
    expect(wrongDecoderHint(audio.bytes, "image")).toContain("噪点");
  });
});
