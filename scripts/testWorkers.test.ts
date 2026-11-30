import { describe, expect, it } from "vitest";

import { resolveWorkerCount } from "./testWorkers.ts";

/**
 * `resolveWorkerCount` is the single place where both test runners decide how
 * many processes to spawn, so a regression here either throttles a fast machine
 * or fork-bombs a small one. The core count is injected on purpose: asserting on
 * `cpus().length` would make the suite pass or fail depending on the host.
 */
describe("resolveWorkerCount", () => {
  describe("derivation when no override is given", () => {
    it("halves the core count and rounds up", () => {
      expect(resolveWorkerCount(undefined, 4)).toBe(2);
      expect(resolveWorkerCount(undefined, 6)).toBe(3);
      expect(resolveWorkerCount(undefined, 8)).toBe(4);
    });

    it("clamps the floor at 2 so a single-core container still parallelises", () => {
      expect(resolveWorkerCount(undefined, 1)).toBe(2);
      expect(resolveWorkerCount(undefined, 2)).toBe(2);
      expect(resolveWorkerCount(undefined, 3)).toBe(2);
    });

    it("clamps the ceiling at 4 so a 64-core host does not spawn 32 jsdom heaps", () => {
      expect(resolveWorkerCount(undefined, 10)).toBe(4);
      expect(resolveWorkerCount(undefined, 64)).toBe(4);
      // 9 cores would derive 5, which must be pulled back to the cap.
      expect(resolveWorkerCount(undefined, 9)).toBe(4);
    });
  });

  describe("explicit override", () => {
    it("takes precedence over the derived value", () => {
      expect(resolveWorkerCount("3", 64)).toBe(3);
      expect(resolveWorkerCount("4", 2)).toBe(4);
    });

    it("honours 1 even though the derived window starts at 2", () => {
      // The whole point of the override is forcing a single worker on a
      // memory-constrained host, so it must not be clamped back up to 2.
      expect(resolveWorkerCount("1", 16)).toBe(1);
    });

    it("trims surrounding whitespace", () => {
      expect(resolveWorkerCount("  3  ", 2)).toBe(3);
    });

    it("truncates a fractional override instead of returning a fraction", () => {
      expect(resolveWorkerCount("3.9", 2)).toBe(3);
    });
  });

  describe("degenerate overrides fall back to the derived value", () => {
    it("ignores zero", () => {
      expect(resolveWorkerCount("0", 8)).toBe(4);
      expect(resolveWorkerCount("0", 2)).toBe(2);
    });

    it("ignores negative numbers", () => {
      expect(resolveWorkerCount("-4", 8)).toBe(4);
      expect(resolveWorkerCount("-1", 2)).toBe(2);
    });

    it("ignores non-numeric text", () => {
      expect(resolveWorkerCount("abc", 8)).toBe(4);
      // `parseInt` reads the leading digits, so this is a valid override of 2 —
      // distinct from the derived value of 4 on an 8-core host.
      expect(resolveWorkerCount("2workers", 8)).toBe(2);
    });

    it("ignores an empty or whitespace-only value", () => {
      expect(resolveWorkerCount("", 8)).toBe(4);
      expect(resolveWorkerCount("   ", 8)).toBe(4);
    });

    it("ignores undefined", () => {
      expect(resolveWorkerCount(undefined, 8)).toBe(4);
    });
  });

  describe("oversized override", () => {
    it("clamps to the hard ceiling of 32", () => {
      expect(resolveWorkerCount("33", 8)).toBe(32);
      expect(resolveWorkerCount("1000", 8)).toBe(32);
    });

    it("leaves a value at the ceiling untouched", () => {
      expect(resolveWorkerCount("32", 8)).toBe(32);
    });
  });

  describe("degenerate core counts", () => {
    it("substitutes 2 cores when the reported count is unusable", () => {
      expect(resolveWorkerCount(undefined, 0)).toBe(2);
      expect(resolveWorkerCount(undefined, -8)).toBe(2);
      expect(resolveWorkerCount(undefined, Number.NaN)).toBe(2);
    });
  });

  describe("contract", () => {
    it("always returns a positive integer within [1, 32]", () => {
      const inputs: Array<string | undefined> = [undefined, "", "0", "-1", "abc", "1", "3", "9999"];
      const cores = [1, 2, 3, 8, 64, 0, Number.NaN];
      for (const raw of inputs) {
        for (const coreCount of cores) {
          const workers = resolveWorkerCount(raw, coreCount);
          expect(Number.isInteger(workers), `${raw}/${coreCount} -> ${workers}`).toBe(true);
          expect(workers).toBeGreaterThanOrEqual(1);
          expect(workers).toBeLessThanOrEqual(32);
        }
      }
    });

    it("derives a sane default from this machine's real core count", () => {
      // No override: the value every developer and CI get by default.
      const workers = resolveWorkerCount(undefined);
      expect(workers).toBeGreaterThanOrEqual(2);
      expect(workers).toBeLessThanOrEqual(4);
    });
  });
});
