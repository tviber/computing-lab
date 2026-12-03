import { describe, expect, it } from "vitest";
import { defaultControls } from "../domain/forensics.ts";
import {
  DECODING_CORE_STAGES,
  DECODING_STAGES,
  decodingStageUnlocked,
  getDecodingStage,
  nextDecodingStage,
} from "../domain/stages.ts";
import {
  createDecodingLessonState,
  draftOf,
  sanitizeDraft,
  transitionDecodingLesson,
  type DecodingLessonState,
} from "./state.ts";

function loaded(passedStages: number[] = []): DecodingLessonState {
  return transitionDecodingLesson(createDecodingLessonState(1), {
    type: "load-project",
    currentStage: Math.max(...passedStages, 0) + 1,
    passedStages,
    drafts: {},
    payloads: {},
  });
}

describe("decoding lesson state", () => {
  it("persists bounded controls and bumps the result revision", () => {
    const state = loaded();
    const after = transitionDecodingLesson(state, {
      type: "set-controls",
      patch: { shift: 500, width: 0 },
    });
    expect(draftOf(after).controls).toEqual({ ...defaultControls(1), shift: 26, width: 1 });
    expect(after.inputRevisions[1]).toBe(1);
    expect(after.saveStatusByStage[1]).toBe("dirty");
  });

  it("stores data-only verdicts and invalidates stale submission revisions", () => {
    let state = loaded([1, 2, 3]);
    state = transitionDecodingLesson(state, { type: "select-stage", stageIndex: 4 });
    state = transitionDecodingLesson(state, {
      type: "set-verdict",
      fileIndex: 0,
      stageIndex: 4,
      verdict: { decoder: "audio", fingerprint: [100, 234] },
    });
    expect(draftOf(state).verdicts[0]).toEqual({ decoder: "audio", fingerprint: [100, 234] });
    expect(state.inputRevisions[4]).toBe(1);
    const stale = transitionDecodingLesson(state, {
      type: "set-verdict",
      fileIndex: 0,
      stageIndex: 5,
      verdict: { decoder: "image" },
    });
    expect(stale).toBe(state);
  });

  it("sanitizes legacy drafts without requiring the removed concept flow", () => {
    const legacy = sanitizeDraft({
      code: "x".repeat(20000),
      fills: { "1": "old fill" },
      conceptAnswers: { "old-question": 99 },
      verdicts: [{ decoder: "text", text: "hi" }, { decoder: "old decoder" }],
    });
    expect(legacy.code).toHaveLength(12000);
    expect(legacy.fills).toEqual({ "1": "old fill" });
    expect(legacy.conceptAnswers).toEqual({ "old-question": 99 });
    expect(legacy.verdicts).toEqual([{ decoder: "text", text: "hi" }, null]);
    expect(sanitizeDraft({ code: "old editor only" }).controls).toBeUndefined();
  });

  it("bounds restored audio fingerprints and controls", () => {
    const draft = sanitizeDraft({
      controls: { bitPlane: 40, width: 999, shift: -90 },
      verdicts: [{ decoder: "audio", fingerprint: [2, 3] }],
    });
    expect(draft.controls?.bitPlane).toBe(7);
    expect(draft.controls?.width).toBe(32);
    expect(draft.verdicts[0]?.fingerprint).toEqual([2, 3]);
  });

  it("clears the displayed verdict when its input is edited without undoing progress", () => {
    const checked = transitionDecodingLesson(loaded(), {
      type: "judge-result",
      outcome: {
        passed: true,
        currentStage: 2,
        passedStages: [1],
        parts: [],
        submissionId: "passed-note",
      },
    });
    const edited = transitionDecodingLesson(checked, {
      type: "set-controls",
      patch: { shift: 1 },
    });
    expect(edited.judgeOutcome).toBeNull();
    expect(edited.passedStages).toEqual([1]);
  });

  it("invalidates worker results when conflict recovery replaces the executed draft", () => {
    let state = loaded([1, 2, 3, 4, 5]);
    state = transitionDecodingLesson(state, { type: "set-code", code: "local decoder" });
    const beforeConflict = state.inputRevisions[6];
    state = transitionDecodingLesson(state, {
      type: "resolve-save-conflict",
      stageIndex: 6,
      draft: { code: "remote decoder", fills: {}, conceptAnswers: {}, verdicts: [] },
      revision: 2,
    });
    expect(state.inputRevisions[6]).toBe(beforeConflict + 1);
    expect(draftOf(state).code).toBe("remote decoder");
    const beforeRestore = state.inputRevisions[6];
    state = transitionDecodingLesson(state, { type: "restore-conflict-draft", stageIndex: 6 });
    expect(state.inputRevisions[6]).toBe(beforeRestore + 1);
    expect(draftOf(state).code).toBe("local decoder");
  });

  it("unlocks the six evidence actions in order", () => {
    expect(DECODING_STAGES.map((stage) => stage.index)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(DECODING_CORE_STAGES).toHaveLength(6);
    expect(decodingStageUnlocked([], 1)).toBe(true);
    expect(decodingStageUnlocked([], 2)).toBe(false);
    expect(decodingStageUnlocked([1, 2, 3], 4)).toBe(true);
    expect(decodingStageUnlocked([1, 2, 3], 6)).toBe(false);
    expect(decodingStageUnlocked([1, 2, 3, 4, 5], 6)).toBe(true);
    expect(nextDecodingStage([1, 2, 3, 4, 5])).toBe(6);
    expect(getDecodingStage(6)?.kind).toBe("repair");
  });

  it("keeps conflict recovery and reset behavior", () => {
    const staffLoaded = transitionDecodingLesson(createDecodingLessonState(1), {
      type: "load-project",
      currentStage: 1,
      passedStages: [],
      drafts: { 1: { code: "legacy", fills: {}, conceptAnswers: {}, verdicts: [] } },
      payloads: {},
      freeNavigation: true,
    });
    const jumped = transitionDecodingLesson(staffLoaded, { type: "select-stage", stageIndex: 6 });
    expect(jumped.stageIndex).toBe(1);
    const unlocked = transitionDecodingLesson(
      { ...staffLoaded, passedStages: [1, 2, 3, 4, 5] },
      { type: "select-stage", stageIndex: 6 },
    );
    expect(unlocked.stageIndex).toBe(6);
    const afterReset = transitionDecodingLesson(jumped, {
      type: "load-project",
      currentStage: 1,
      passedStages: [],
      drafts: {},
      payloads: {},
      freeNavigation: true,
      isReset: true,
    });
    expect(afterReset.stageIndex).toBe(1);
    expect(afterReset.freeNavigation).toBe(true);
    expect(draftOf(afterReset, 1).fills).toEqual({});
    expect(afterReset.judgeOutcome).toBeNull();
  });
});
