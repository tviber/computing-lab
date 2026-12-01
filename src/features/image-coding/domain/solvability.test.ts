import { describe, expect, it } from "vitest";
import { badgeToMask } from "./badge.ts";
import { officialBadge, publicBadges } from "./fixtures.ts";
import {
  collidingPairsAt,
  forgePlan,
  hasPassingForge,
  hasPassingLoadout,
  isWithinLoadout,
  legalTransfers,
  loadoutPasses,
  minimalOverrides,
  minimalPassingSide,
  passingLoadout,
  passingTable,
  passingTransfer,
  tablePasses,
  transferPasses,
} from "./solvability.ts";
import { nnTable } from "./quantize.ts";

const CARDS = publicBadges();

describe("stage 1 solvability", () => {
  it("has collisions at 4×4, so the first experiment fails for a reason", () => {
    expect(collidingPairsAt(CARDS, 4)).toBeGreaterThan(0);
  });

  it("becomes solvable at a side that fits the 256-cell budget", () => {
    const side = minimalPassingSide(CARDS);
    expect(side).not.toBeNull();
    expect(side! * side!).toBeLessThanOrEqual(256);
  });

  it("is harder than 4×4 but never harder than 16×16", () => {
    const side = minimalPassingSide(CARDS)!;
    expect(side).toBeGreaterThan(4);
    expect(side).toBeLessThanOrEqual(16);
  });
});

describe("stage 2 solvability", () => {
  it("offers at least eight flips that keep the 8×8 code unchanged", () => {
    const plan = forgePlan(badgeToMask(officialBadge()));
    expect(plan.length).toBeGreaterThanOrEqual(8);
    expect(hasPassingForge(badgeToMask(officialBadge()))).toBe(true);
  });
});

describe("stage 3 solvability", () => {
  it("has a passing loadout inside the four-cartridge budget", () => {
    const loadout = passingLoadout(CARDS, 4);
    expect(loadout).not.toBeNull();
    expect(loadout!.length).toBeLessThanOrEqual(4);
    expect(loadoutPasses(CARDS, loadout!)).toBe(true);
    expect(hasPassingLoadout(CARDS, 4)).toBe(true);
  });

  it("also has failing loadouts, so the puzzle is not free", () => {
    expect(loadoutPasses(CARDS, [0])).toBe(false);
  });
});

describe("stage 4 solvability", () => {
  it("reaches every card with at most four table edits", () => {
    const overrides = minimalOverrides(CARDS, [0, 1, 2, 3], 4);
    expect(overrides).not.toBeNull();
    expect(overrides!).toBeLessThanOrEqual(4);
  });

  it("the default table alone is not enough", () => {
    expect(tablePasses(CARDS, nnTable([0, 1, 2, 3]))).toBe(false);
  });

  it("a passing table only uses welded cartridges plus paper", () => {
    const table = passingTable(CARDS, [0, 1, 2, 3], 4);
    expect(table).not.toBeNull();
    expect(isWithinLoadout(table!, [0, 1, 2, 3])).toBe(true);
    expect(tablePasses(CARDS, table!)).toBe(true);
  });
});

describe("stage 5 solvability", () => {
  it("lists only transfers inside the 256-bit budget", () => {
    for (const transfer of legalTransfers(256)) {
      expect(transfer.width * transfer.height * transfer.bits).toBeLessThanOrEqual(256);
    }
  });

  it("has a passing transfer inside the budget", () => {
    const transfer = passingTransfer(CARDS, 256);
    expect(transfer).not.toBeNull();
    expect(transfer!.width * transfer!.height * transfer!.bits).toBeLessThanOrEqual(256);
    expect(transferPasses(CARDS, transfer!)).toBe(true);
  });

  it("does not let the most expensive legal transfer be free either", () => {
    // 16×16 at one bit is the cheapest full-resolution option; it must not pass,
    // otherwise the budget would never force a real trade-off.
    expect(transferPasses(CARDS, { width: 16, height: 16, bits: 1 })).toBe(false);
  });
});
