/**
 * Server-side gate for 《极限传图》.
 *
 * These assertions run over the *judge* gallery — public eight plus hidden eight
 * — because a stage that is solvable in the browser showcase can still be
 * impossible once the hidden cards join. Stage numbers may only be tuned by
 * adjusting the palette axes in `domain/palette.ts`, never by loosening judging.
 */

import { describe, expect, it } from "vitest";
import { badgeSignature, badgeToMask } from "../../../src/features/image-coding/domain/badge.ts";
import {
  bitmaskToBase64,
  cloneMask,
  setBit,
} from "../../../src/features/image-coding/domain/bits.ts";
import { officialBadge, publicBadges } from "../../../src/features/image-coding/domain/fixtures.ts";
import { maskKey } from "../../../src/features/image-coding/domain/bits.ts";
import {
  collidingPairsAt,
  forgePlan,
  loadoutPasses,
  minimalOverrides,
  minimalPassingSide,
  passingLoadout,
  passingTable,
  passingTransfer,
  transferPasses,
} from "../../../src/features/image-coding/domain/solvability.ts";
import { evaluateImageCodingSubmission } from "../../../src/features/image-coding/lesson/judge.ts";
import type { JudgeProject } from "../../../src/shared/lab/judging.ts";
import { galleryIds, hiddenBadges, judgeGallery } from "./hiddenSet.ts";

const GALLERY = judgeGallery();

function openProject(passedStages: number[] = [1, 2, 3, 4, 5]): JudgeProject<unknown> {
  return {
    userId: "u-1",
    labId: "image-coding",
    currentStage: 1,
    passedStages,
    unlockedSubmodules: [],
    drafts: {},
  };
}

/** A board that keeps the official 8×8 code but moves eight cells. */
function forgedBoard(): string {
  const board = cloneMask(badgeToMask(officialBadge()));
  for (const cell of forgePlan(badgeToMask(officialBadge()), 8)) {
    setBit(board, cell.x, cell.y, board.cells[cell.y * 16 + cell.x] === 1 ? 0 : 1);
  }
  return bitmaskToBase64(board);
}

/** Judges one body and unwraps the evaluation into its result or its error. */
function judge(
  stageIndex: number,
  body: Record<string, unknown>,
  passedStages: number[] = [1, 2, 3, 4, 5],
  options?: { bypassLock?: boolean },
) {
  const outcome = evaluateImageCodingSubmission(
    openProject(passedStages),
    stageIndex,
    body,
    GALLERY,
    options,
  );
  return "error" in outcome ? outcome : outcome.result;
}

describe("the hidden gallery", () => {
  it("adds eight hidden cards to the public eight", () => {
    expect(publicBadges()).toHaveLength(8);
    expect(hiddenBadges()).toHaveLength(8);
    expect(GALLERY).toHaveLength(16);
  });

  it("never repeats an id, label, mask or signature", () => {
    expect(new Set(galleryIds()).size).toBe(16);
    expect(new Set(GALLERY.map((entry) => entry.label)).size).toBe(16);
    expect(new Set(GALLERY.map((entry) => badgeSignature(entry.badge))).size).toBe(16);
    expect(new Set(GALLERY.map((entry) => maskKey(badgeToMask(entry.badge)))).size).toBe(16);
  });

  it("labels the hidden cards 证-09 … 证-16 in order", () => {
    expect(hiddenBadges().map((entry) => entry.label)).toEqual([
      "证-09",
      "证-10",
      "证-11",
      "证-12",
      "证-13",
      "证-14",
      "证-15",
      "证-16",
    ]);
  });

  it("is stable across calls (the cache cannot drift)", () => {
    expect(galleryIds(judgeGallery())).toEqual(galleryIds(GALLERY));
  });
});

describe("stage gates over the full sixteen-card gallery", () => {
  it("stage 1: still collides at 4×4 and is solvable within the cell budget", () => {
    expect(collidingPairsAt(GALLERY, 4)).toBeGreaterThan(0);
    const side = minimalPassingSide(GALLERY);
    expect(side).not.toBeNull();
    expect(side! * side!).toBeLessThanOrEqual(256);
  });

  it("stage 1: passes at the minimal side and fails at 4×4", () => {
    const side = minimalPassingSide(GALLERY)!;
    const pass = judge(1, { n: side });
    expect("passed" in pass && pass.passed).toBe(true);
    expect("total" in pass && pass.total).toBe(16);

    const fail = judge(1, { n: 4 });
    expect("passed" in fail && fail.passed).toBe(false);
    expect("collisions" in fail && fail.collisions!.length).toBeGreaterThan(0);
  });

  it("stage 1: rejects an out-of-range side and a non-numeric body", () => {
    for (const n of [1, 17, 20, 2.5, 8.5, "8", null, undefined]) {
      const outcome = judge(1, { n });
      expect("error" in outcome && outcome.error).toBe("invalid-side");
    }
  });

  it("stage 2: a forged board keeps the code and moves eight cells", () => {
    const encoded = forgedBoard();
    const pass = judge(2, { board: { width: 16, height: 16, b64: encoded } });
    expect("passed" in pass && pass.passed).toBe(true);
    expect("forge" in pass && pass.forge!.signatureDiffs).toEqual([]);
    expect("forge" in pass && pass.forge!.editDistance).toBeGreaterThanOrEqual(8);
  });

  it("stage 2: refuses the untouched official artwork", () => {
    const encoded = bitmaskToBase64(badgeToMask(officialBadge()));
    const outcome = judge(2, { board: { width: 16, height: 16, b64: encoded } });
    expect("passed" in outcome && outcome.passed).toBe(false);
    expect("budget" in outcome && outcome.budget!.withinBudget).toBe(false);
  });

  it("stage 2: rejects a board that is not a packed 16×16 mask", () => {
    for (const board of [
      null,
      {},
      { width: 8, height: 8, b64: "AAAA" },
      { width: 16, height: 16, b64: "!!" },
    ]) {
      const outcome = judge(2, { board });
      expect("error" in outcome && outcome.error).toBe("invalid-board");
    }
  });

  it("stage 3: a four-cartridge loadout passes inside the slot budget", () => {
    const loadout = passingLoadout(GALLERY, 4);
    expect(loadout).not.toBeNull();
    expect(loadout!.length).toBeLessThanOrEqual(4);
    expect(loadoutPasses(GALLERY, loadout!)).toBe(true);

    const pass = judge(3, { toners: loadout! });
    expect("passed" in pass && pass.passed).toBe(true);
  });

  it("stage 3: five cartridges are over the four-slot budget", () => {
    const over = judge(3, { toners: [0, 1, 2, 3, 4] });
    expect("error" in over).toBe(false);
    expect("budget" in over && over.budget!.withinBudget).toBe(false);
  });

  it("stage 3: rejects an empty or malformed loadout", () => {
    for (const toners of [[], [0, 99], "0123", null]) {
      const outcome = judge(3, { toners });
      expect("error" in outcome && outcome.error).toBe("invalid-toners");
    }
  });

  it("stage 4: at most four table edits reach all sixteen cards", () => {
    const overrides = minimalOverrides(GALLERY, [0, 1, 2, 3], 4);
    expect(overrides).not.toBeNull();
    expect(overrides!).toBeLessThanOrEqual(4);
    const table = passingTable(GALLERY, [0, 1, 2, 3], 4)!;
    const pass = judge(4, { table });
    expect("passed" in pass && pass.passed).toBe(true);
    expect("palette" in pass && pass.palette!.overrides).toBe(overrides);
  });

  it("stage 4: refuses a table that uses an unloaded cartridge", () => {
    const table = passingTable(GALLERY, [0, 1, 2, 3], 4)!;
    const rogue = [...table];
    rogue[0] = 7;
    const outcome = judge(4, { table: rogue });
    expect("error" in outcome && outcome.error).toBe("toner-not-loaded");
  });

  it("stage 4: rejects a table that is not eight entries", () => {
    const outcome = judge(4, { table: [0, 1, 2] });
    expect("error" in outcome && outcome.error).toBe("invalid-table");
  });

  it("stage 5: a passing transfer fits the budget and 16×16×1 does not", () => {
    const transfer = passingTransfer(GALLERY, 256);
    expect(transfer).not.toBeNull();
    expect(transfer!.width * transfer!.height * transfer!.bits).toBeLessThanOrEqual(256);
    expect(transferPasses(GALLERY, transfer!)).toBe(true);

    const pass = judge(5, { ...transfer! });
    expect("passed" in pass && pass.passed).toBe(true);

    const coarse = judge(5, { width: 16, height: 16, bits: 1 });
    expect("passed" in coarse && coarse.passed).toBe(false);

    const over = judge(5, { width: 16, height: 16, bits: 3 });
    expect("budget" in over && over.budget!.withinBudget).toBe(false);
  });

  it("stage 5: rejects an illegal transfer", () => {
    for (const body of [
      { width: 1, height: 8, bits: 2 },
      { width: 8, height: 17, bits: 2 },
      { width: 8, height: 8, bits: 4 },
      { width: 8.5, height: 8, bits: 2 },
      { width: 4, height: 5.5, bits: 1 },
    ]) {
      const outcome = judge(5, body);
      expect("error" in outcome && outcome.error).toBe("invalid-transfer");
    }
  });
});

describe("stage locking", () => {
  it("refuses a stage whose predecessor has not passed", () => {
    const outcome = judge(3, { toners: [0, 1] }, []);
    expect("error" in outcome && outcome.error).toBe("stage-locked");
    expect("error" in outcome && outcome.status).toBe(409);
  });

  it("lets staff bypass the lock", () => {
    const outcome = judge(3, { toners: [0, 1, 2, 3] }, [], { bypassLock: true });
    expect("error" in outcome).toBe(false);
  });

  it("reports an unknown stage instead of guessing", () => {
    const outcome = judge(6, {});
    expect("error" in outcome && outcome.error).toBe("unknown-stage");
  });
});
