import { describe, expect, it } from "vitest";
import { badgeToMask } from "../domain/badge.ts";
import { bitmaskToBase64, getBit } from "../domain/bits.ts";
import { officialBadge } from "../domain/fixtures.ts";
import { TO_PAPER } from "../domain/palette.ts";
import { nnTable } from "../domain/quantize.ts";
import { IMAGE_CODING_STAGES, nextCodingStage } from "../domain/stages.ts";
import type { ImageCodingJudgeResult } from "../domain/protocol.ts";
import {
  boardMaskOf,
  createImageCodingLessonState,
  draftOf,
  isStageUnlocked,
  sanitizeDraft,
  transitionImageCodingLesson,
  type ImageCodingLessonAction,
  type ImageCodingLessonState,
} from "./state.ts";

/** Runs a list of actions from a fresh state, optionally free-navigating. */
function run(actions: ImageCodingLessonAction[], freeNavigation = false): ImageCodingLessonState {
  const initial = createImageCodingLessonState(1, freeNavigation);
  if (freeNavigation) initial.passedStages = [1, 2, 3, 4];
  return actions.reduce((state, action) => transitionImageCodingLesson(state, action), initial);
}

const atStage = (index: number): ImageCodingLessonAction => ({
  type: "select-stage",
  stageIndex: index,
});

const outcome = (passedStages: number[]): ImageCodingJudgeResult => ({
  kind: "sampling",
  stageIndex: 1,
  passed: true,
  accuracy: 1,
  identified: 8,
  total: 8,
  requiredAccuracy: 1,
  budget: { used: 100, limit: 256, withinBudget: true, label: "格子" },
  collisions: [],
  evidence: null,
  forge: null,
  palette: null,
  budgetReport: null,
  submissionId: "s-1",
  currentStage: 2,
  passedStages,
});

describe("stage 1 side length", () => {
  it("keeps a legal side and stores it in the draft", () => {
    expect(draftOf(run([{ type: "set-side", n: 10 }])).n).toBe(10);
  });

  it("ignores a side outside 2..16 instead of clamping silently", () => {
    expect(draftOf(run([{ type: "set-side", n: 1 }])).n).toBeNull();
    expect(draftOf(run([{ type: "set-side", n: 17 }])).n).toBeNull();
  });
});

describe("stage 2 board painting", () => {
  it("starts from the official artwork before the first edit", () => {
    const mask = boardMaskOf(draftOf(createImageCodingLessonState(1, true)));
    expect(mask.width).toBe(16);
    expect(bitmaskToBase64(mask)).toBe(bitmaskToBase64(badgeToMask(officialBadge())));
  });

  it("flips exactly the painted cell", () => {
    const state = run([atStage(2), { type: "paint-cell", x: 3, y: 4, value: 1 }], true);
    const mask = boardMaskOf(draftOf(state));
    expect(getBit(mask, 3, 4)).toBe(1);
    expect(getBit(mask, 3, 5)).toBe(0);
  });

  it("ignores coordinates outside the 16×16 board", () => {
    const paint = (x: number, y: number) =>
      run([atStage(2), { type: "paint-cell", x, y, value: 1 }], true);
    expect(draftOf(paint(16, 0)).board).toBe("");
    expect(draftOf(paint(0, -1)).board).toBe("");
  });

  it("restores the official artwork on reset", () => {
    const state = run(
      [atStage(2), { type: "paint-cell", x: 1, y: 1, value: 1 }, { type: "reset-board" }],
      true,
    );
    expect(draftOf(state).board).toBe("");
  });
});

describe("stage 3 cartridges", () => {
  it("keeps the loadout sorted and duplicate-free", () => {
    const state = run(
      [
        atStage(3),
        { type: "toggle-toner", index: 5 },
        { type: "toggle-toner", index: 1 },
        { type: "toggle-toner", index: 5 },
      ],
      true,
    );
    expect(draftOf(state).toners).toEqual([1]);
  });

  it("ignores cartridges outside the rack", () => {
    const state = run([atStage(3), { type: "toggle-toner", index: 8 }], true);
    expect(draftOf(state).toners).toEqual([]);
  });
});

describe("stage 4 override quota", () => {
  const loadout = [0, 1, 2, 3];
  const defaults = nnTable(loadout);

  it("allows the first four edits and refuses the fifth", () => {
    // Four edits, each moving a different source ink to paper.
    let state = run([atStage(4)], true);
    for (const sourceIndex of [1, 2, 3, 4]) {
      state = transitionImageCodingLesson(state, {
        type: "assign-override",
        sourceIndex,
        target: -1,
      });
    }
    expect(draftOf(state).table).not.toBeNull();
    expect(draftOf(state).table).toHaveLength(8);

    const fifth = transitionImageCodingLesson(state, {
      type: "assign-override",
      sourceIndex: 5,
      target: -1,
    });
    expect(draftOf(fifth).table).toEqual(draftOf(state).table);
  });

  it("refuses a cartridge that is not welded into the printer", () => {
    const state = run([atStage(4), { type: "assign-override", sourceIndex: 1, target: 7 }], true);
    expect(state.drafts[4]?.table).toBeUndefined();
  });

  it("ignores a source ink outside 1..8", () => {
    const state = run([atStage(4), { type: "assign-override", sourceIndex: 9, target: -1 }], true);
    expect(state.drafts[4]?.table).toBeUndefined();
  });

  it("starts from the default nearest-toner table", () => {
    const stage = IMAGE_CODING_STAGES.find((item) => item.index === 4)!;
    expect(nnTable(stage.fixedLoadout ?? [])).toEqual(defaults);
  });
});

describe("stage 4 row alignment", () => {
  const stage4 = IMAGE_CODING_STAGES.find((item) => item.index === 4)!;
  const defaults = nnTable(stage4.fixedLoadout ?? []);

  it("writes the slot the panel drew, for all eight rows", () => {
    for (let sourceIndex = 0; sourceIndex < 8; sourceIndex += 1) {
      // Every ink except 素白 already prints on a cartridge, so paper is a change
      // for those seven; 素白 defaults to paper, so black is its change.
      const target = defaults[sourceIndex] === TO_PAPER ? 0 : TO_PAPER;
      const state = run([atStage(4), { type: "assign-override", sourceIndex, target }], true);
      const table = draftOf(state).table;
      expect(table, `row ${sourceIndex}`).not.toBeNull();
      expect(table![sourceIndex], `row ${sourceIndex}`).toBe(target);
      expect(table![sourceIndex]).not.toBe(defaults[sourceIndex]);
      // Nothing else moved: a one-off write, never a shifted one.
      expect(table!.filter((_, slot) => slot !== sourceIndex)).toEqual(
        defaults.filter((_, slot) => slot !== sourceIndex),
      );
    }
  });

  it("keeps the last row (素白) writable instead of dropping its action", () => {
    const state = run([atStage(4), { type: "assign-override", sourceIndex: 7, target: 0 }], true);
    expect(draftOf(state).table?.[7]).toBe(0);
  });

  it("ignores a source index past the last row", () => {
    const state = run([atStage(4), { type: "assign-override", sourceIndex: 8, target: 0 }], true);
    expect(state.drafts[4]?.table).toBeUndefined();
  });
});

describe("project hydration", () => {
  const loadProject = (
    currentStage: number,
    passedStages: number[],
    extra: { isReset?: boolean; freeNavigation?: boolean } = {},
  ): ImageCodingLessonAction => ({
    type: "load-project",
    currentStage,
    passedStages,
    drafts: {},
    ...extra,
  });

  it("lands on the server's current stage on the first load", () => {
    // A refresh without `?stage=` must resume stage 2, not snap back to stage 1.
    const state = run([loadProject(2, [1])]);
    expect(state.stageIndex).toBe(2);
    expect(state.hydrated).toBe(true);
  });

  it("keeps the stage the student opened when a later payload arrives", () => {
    let state = run([loadProject(2, [1, 2, 3]), atStage(4)]);
    expect(state.stageIndex).toBe(4);

    state = transitionImageCodingLesson(state, loadProject(2, [1, 2, 3]));
    expect(state.stageIndex).toBe(4);
  });

  it("falls back to the first stage while the server's stage is still locked", () => {
    const state = run([loadProject(5, [])]);
    expect(state.stageIndex).toBe(1);
  });

  it("keeps staff on the first stage until its prerequisites are passed", () => {
    const state = run([loadProject(5, [])], true);
    expect(state.stageIndex).toBe(1);
  });

  it("still follows the reset payload", () => {
    let state = run([loadProject(3, [1, 2])]);
    expect(state.stageIndex).toBe(3);

    state = transitionImageCodingLesson(state, loadProject(1, [], { isReset: true }));
    expect(state.stageIndex).toBe(1);
  });
});

describe("stage 5 transfer", () => {
  it("stores each dimension independently", () => {
    let state = run([atStage(5), { type: "set-transfer", width: 8 }], true);
    state = transitionImageCodingLesson(state, { type: "set-transfer", height: 6 });
    state = transitionImageCodingLesson(state, { type: "set-transfer", bits: 2 });
    expect(draftOf(state)).toMatchObject({ width: 8, height: 6, bits: 2 });
  });

  it("rejects illegal values without touching the stored ones", () => {
    let state = run([atStage(5), { type: "set-transfer", width: 8, height: 8, bits: 3 }], true);
    state = transitionImageCodingLesson(state, { type: "set-transfer", bits: 4 as unknown as 1 });
    state = transitionImageCodingLesson(state, { type: "set-transfer", width: 99 });
    expect(draftOf(state)).toMatchObject({ width: 8, height: 8, bits: 3 });
  });
});

describe("judging and navigation", () => {
  it("records a pass and moves to the next stage", () => {
    const state = run([{ type: "judge-result", outcome: outcome([1]) }]);
    expect(state.passedStages).toEqual([1]);
    expect(state.currentStage).toBe(nextCodingStage([1]));
  });

  it("clears the verdict as soon as the draft changes", () => {
    let state = run([{ type: "judge-result", outcome: outcome([1]) }]);
    state = transitionImageCodingLesson(state, { type: "set-side", n: 12 });
    expect(state.judgeOutcome).toBeNull();
  });

  it("locks a stage whose predecessor has not passed", () => {
    const state = createImageCodingLessonState(1, false);
    expect(isStageUnlocked(state, 1)).toBe(true);
    expect(isStageUnlocked(state, 2)).toBe(false);
    expect(transitionImageCodingLesson(state, atStage(2)).stageIndex).toBe(1);
  });

  it("keeps staff navigation behind the same stage prerequisites", () => {
    const state = createImageCodingLessonState(1, true);
    expect(transitionImageCodingLesson(state, atStage(5)).stageIndex).toBe(1);
  });
});

describe("sanitizeDraft", () => {
  it("clamps a hostile stored draft back into the legal domain", () => {
    const clean = sanitizeDraft({
      n: 99,
      board: "not-a-board",
      toners: [0, 9, 2],
      table: [0, 1, 2],
      width: 0,
      height: 40,
      bits: 9,
    });
    expect(clean).toEqual({
      n: null,
      board: "",
      toners: [],
      table: null,
      width: null,
      height: null,
      bits: null,
    });
  });

  it("keeps a legal draft intact", () => {
    const board = bitmaskToBase64(badgeToMask(officialBadge()));
    const table = nnTable([0, 1, 2, 3]);
    expect(
      sanitizeDraft({ n: 8, board, toners: [1, 2], table, width: 4, height: 5, bits: 2 }),
    ).toEqual({ n: 8, board, toners: [1, 2], table, width: 4, height: 5, bits: 2 });
  });

  it("treats a non-object as an empty draft", () => {
    expect(sanitizeDraft(null).n).toBeNull();
    expect(sanitizeDraft("nope").toners).toEqual([]);
  });
});
