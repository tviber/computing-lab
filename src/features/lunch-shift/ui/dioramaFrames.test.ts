import { describe, expect, it } from "vitest";
import { actorFrame, DIORAMA_FRAMES } from "./dioramaFrames.ts";

describe("pressure-state diorama frames", () => {
  it("maps four local frames for every generated pressure state", () => {
    for (const role of [
      "chef-panic",
      "runner-sprint",
      "customer-furious",
      "wok-overheat",
    ] as const) {
      expect(DIORAMA_FRAMES[role]).toHaveLength(4);
      expect(DIORAMA_FRAMES[role].every((src) => src.includes(`/frames/${role}-`))).toBe(true);
    }
  });
  it("keeps pressure motion on the deterministic tick and freezes for reduced motion", () => {
    expect(actorFrame("chef-panic", "panic", 0)).toBe(1);
    expect(actorFrame("chef-panic", "panic", 4)).toBe(2);
    expect(actorFrame("runner-sprint", "sprint", 4)).toBe(1);
    expect(actorFrame("customer-furious", "furious", 4, true)).toBe(0);
    expect(actorFrame("wok-overheat", "overheat", 4, true)).toBe(2);
  });
});
