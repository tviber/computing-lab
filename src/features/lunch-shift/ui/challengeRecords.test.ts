import { beforeEach, expect, it, vi } from "vitest";
import { createChallengeSession } from "../domain/challengeSession.ts";
import { readChallengeRecord, writeChallengeRecord } from "./challengeRecords.ts";

beforeEach(() => localStorage.clear());
const record = () => ({
  stats: createChallengeSession({ seed: "s", assignment: null, priority: null }).stats,
  reputation: 0,
});
it("keeps last and best separate and isolates seed, preset, intervention variant", () => {
  const best = record();
  best.stats.onTime = 10;
  writeChallengeRecord("slow-flood", "s", "pure", best);
  writeChallengeRecord("slow-flood", "s", "pure", record());
  expect(readChallengeRecord("slow-flood", "s", "pure")?.last.stats.onTime).toBe(0);
  expect(readChallengeRecord("slow-flood", "s", "pure")?.best.stats.onTime).toBe(10);
  expect(readChallengeRecord("slow-flood", "s", "assisted")).toBeNull();
  expect(readChallengeRecord("urgent-burst", "s", "pure")).toBeNull();
  expect(readChallengeRecord("slow-flood", "other", "pure")).toBeNull();
});
it("ignores malformed statistics and blocked storage", () => {
  const invalid = record();
  invalid.stats.onTime = NaN;
  writeChallengeRecord("slow-flood", "s", "pure", invalid);
  expect(readChallengeRecord("slow-flood", "s", "pure")).toBeNull();
  const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("full");
  });
  expect(() => writeChallengeRecord("slow-flood", "s", "pure", record())).not.toThrow();
  spy.mockRestore();
});
