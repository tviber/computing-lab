import { describe, expect, it } from "vitest";
import { createExtendedRushState, trimRushHistory } from "./rushGame.ts";
import { challengeUnlocked, generateWave, waveDifficulty } from "./waveGenerator.ts";

describe("deterministic challenge waves", () => {
  it("replays exactly from the same seed and changes with a different seed", () => {
    expect(generateWave("urgent-burst", "class-a")).toEqual(
      generateWave("urgent-burst", "class-a"),
    );
    expect(generateWave("urgent-burst", "class-a")).not.toEqual(
      generateWave("urgent-burst", "class-b"),
    );
  });
  it("encodes each requested distribution", () => {
    const slow = generateWave("slow-flood", "s");
    expect(
      slow.filter((order) => order.trueDish === "牛肉面" && !order.urgent).length,
    ).toBeGreaterThan(6);
    expect(slow.some((order) => order.urgent)).toBe(true);
    const burst = generateWave("urgent-burst", "s");
    expect(burst.filter((order) => order.urgent).length).toBeGreaterThan(5);
    const trap = generateWave("starvation-trap", "s");
    expect(trap.filter((order) => order.urgent).length).toBeGreaterThan(
      trap.filter((order) => !order.urgent).length,
    );
  });
  it("ramps endless difficulty, respects unlocks, and keeps persistent history bounded", () => {
    expect(waveDifficulty(4).interval).toBeLessThan(waveDifficulty(1).interval);
    expect(waveDifficulty(4).urgentRatio).toBeGreaterThan(waveDifficulty(1).urgentRatio);
    expect(waveDifficulty(4).slowRatio).toBeGreaterThan(waveDifficulty(1).slowRatio);
    expect(challengeUnlocked([], true)).toBe(true);
    expect(challengeUnlocked([1, 2, 3], false)).toBe(false);
    expect(challengeUnlocked([1, 2, 3, 4], false)).toBe(true);
    expect(createExtendedRushState().duration).toBeGreaterThan(400);
    const state = createExtendedRushState();
    state.tickets = Array.from(
      { length: 80 },
      (_, i) => ({ id: i + 1, status: "served" }) as never,
    );
    expect(trimRushHistory(state).tickets.length).toBe(32);
  });
});
