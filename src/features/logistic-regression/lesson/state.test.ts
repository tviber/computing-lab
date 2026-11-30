import { describe, expect, it } from "vitest";
import {
  createLogisticRegressionLessonState,
  draftOf,
  isStageUnlocked,
  sanitizeLogisticRegressionDraft,
  transitionLogisticRegressionLesson,
} from "./state.ts";
import { logisticRegressionStageUnlocked, nextLogisticRegressionStage } from "../domain/stages.ts";

describe("logistic-regression lesson state", () => {
  it("keeps four core stages linear and unlocks three bonuses in sequence", () => {
    expect(logisticRegressionStageUnlocked([], 1)).toBe(true);
    expect(logisticRegressionStageUnlocked([], 2)).toBe(false);
    expect(logisticRegressionStageUnlocked([1], 2)).toBe(true);
    expect(logisticRegressionStageUnlocked([2, 3], 2)).toBe(false);
    expect(logisticRegressionStageUnlocked([2, 3], 4)).toBe(false);
    expect(logisticRegressionStageUnlocked([1, 2, 3], 4)).toBe(true);
    expect(logisticRegressionStageUnlocked([1, 2, 3], 5)).toBe(false);
    expect(logisticRegressionStageUnlocked([1, 2, 3, 4], 5)).toBe(true);
    expect(logisticRegressionStageUnlocked([1, 2, 3, 4], 6)).toBe(false);
    expect(logisticRegressionStageUnlocked([1, 2, 3, 4, 5], 6)).toBe(true);
    expect(logisticRegressionStageUnlocked([1, 2, 3, 4, 5], 7)).toBe(false);
    expect(logisticRegressionStageUnlocked([1, 2, 3, 4, 5, 6], 7)).toBe(true);

    expect(nextLogisticRegressionStage([])).toBe(1);
    expect(nextLogisticRegressionStage([1, 2])).toBe(3);
    expect(nextLogisticRegressionStage([1, 2, 3])).toBe(4);
    expect(nextLogisticRegressionStage([1, 2, 3, 4])).toBe(5);
    expect(nextLogisticRegressionStage([1, 2, 3, 4, 5])).toBe(6);
    expect(nextLogisticRegressionStage([1, 2, 3, 4, 5, 6])).toBe(7);
    expect(nextLogisticRegressionStage([1, 2, 3, 4, 5, 6, 7])).toBe(7);
  });

  it("gives every stage its own default draft, including all optional stages", () => {
    const state = createLogisticRegressionLessonState();
    expect(draftOf(state, 1)).toHaveProperty("variants");
    expect(draftOf(state, 5)).toMatchObject({ yCase: 1, single: null, product: null });
    expect(draftOf(state, 6)).toMatchObject({ logBoth: null, expand: null, bce: null });
    expect(draftOf(state, 7)).toMatchObject({
      eye: null,
      sigmoid: null,
      zj: null,
      cancelled: false,
    });

    const loaded = transitionLogisticRegressionLesson(state, {
      type: "load-project",
      currentStage: 6,
      passedStages: [1, 2, 3, 4, 5],
      drafts: {},
    });
    expect(draftOf(loaded, 4)).toHaveProperty("spam", "");
    expect(sanitizeLogisticRegressionDraft(5, null)).toMatchObject({
      yCase: 1,
      single: null,
      product: null,
    });
    expect(sanitizeLogisticRegressionDraft(6, null)).toMatchObject({ logBoth: null });
    expect(sanitizeLogisticRegressionDraft(7, null)).toMatchObject({ cancelled: false });
  });

  it("clamps and sanitizes out-of-range parameters at the boundary", () => {
    const stage2 = sanitizeLogisticRegressionDraft(2, {
      weights: { 限时: 99, 同学: -99, unknown: 5 },
      bias: -10,
      selectedMsgId: "bogus",
    });
    expect("bias" in stage2 && stage2.bias).toBe(-3);
    if ("weights" in stage2) {
      expect(stage2.weights["限时"]).toBe(4);
      expect(stage2.weights["同学"]).toBe(-4);
      expect(stage2.weights["unknown"]).toBeUndefined();
    }
    expect("selectedMsgId" in stage2 && stage2.selectedMsgId).toBe("spam-1");

    expect(sanitizeLogisticRegressionDraft(3, { eta: 100, epochs: 500 })).toMatchObject({
      eta: 5,
      epochs: 30,
    });

    const hack = sanitizeLogisticRegressionDraft(1, {
      variants: { promo: "限时名额优惠", prize: 42 },
    });
    expect("variants" in hack && hack.variants.promo).toBe("限时名额优惠");
    expect("variants" in hack && hack.variants.prize.length).toBeGreaterThan(10);

    const likelihood = sanitizeLogisticRegressionDraft(5, {
      single: "made-up",
      product: "sum",
    });
    expect(likelihood).toMatchObject({ single: null, product: "sum" });

    const logLoss = sanitizeLogisticRegressionDraft(6, {
      logBoth: "ln-both",
      expand: "made-up",
      bce: "negative",
      cancelled: "yes",
    });
    expect(logLoss).toMatchObject({ logBoth: "ln-both", expand: null, bce: "negative" });

    const chainRule = sanitizeLogisticRegressionDraft(7, {
      eye: "quotient",
      sigmoid: "made-up",
      zj: "xj",
      cancelled: "yes",
    });
    expect(chainRule).toMatchObject({
      eye: "quotient",
      sigmoid: null,
      zj: "xj",
      cancelled: false,
    });
  });

  it("handles OCC save status, conflict backup restore, and stage navigation", () => {
    let state = createLogisticRegressionLessonState(1);
    state = transitionLogisticRegressionLesson(state, {
      type: "update-draft",
      stageIndex: 1,
      draft: { variants: { promo: "限时名额优惠到账", prize: "名额有限限时优惠" } },
    });
    expect(state.saveStatusByStage[1]).toBe("dirty");

    state = transitionLogisticRegressionLesson(state, { type: "mark-saving", stageIndex: 1 });
    state = transitionLogisticRegressionLesson(state, {
      type: "resolve-save-conflict",
      stageIndex: 1,
      draft: { variants: { promo: "服务端版本", prize: "服务端版本二" } },
      revision: 3,
    });
    expect(state.saveStatusByStage[1]).toBe("conflict");
    expect(state.draftRevisions[1]).toBe(3);
    expect(draftOf(state, 1)).toMatchObject({ variants: { promo: "服务端版本" } });

    state = transitionLogisticRegressionLesson(state, {
      type: "restore-conflict-draft",
      stageIndex: 1,
    });
    expect(draftOf(state, 1)).toMatchObject({ variants: { promo: "限时名额优惠到账" } });
    expect(state.saveStatusByStage[1]).toBe("dirty");

    state = transitionLogisticRegressionLesson(state, { type: "select-stage", stageIndex: 2 });
    expect(state.stageIndex).toBe(1);
    expect(isStageUnlocked(state, 4)).toBe(false);
  });

  it("ignores draft updates for stages that are not on screen", () => {
    const state = createLogisticRegressionLessonState(1);
    const next = transitionLogisticRegressionLesson(state, {
      type: "update-draft",
      stageIndex: 2,
      draft: { weights: { 限时: 3 }, bias: 0, selectedMsgId: "spam-1" },
    });
    expect(next).toBe(state);
  });

  it("honors unlocked requested stages and otherwise opens the next available stage", () => {
    const serverProject = {
      type: "load-project" as const,
      currentStage: 4,
      passedStages: [1, 2, 3],
      drafts: {},
    };

    const pinnedFirstStage = transitionLogisticRegressionLesson(
      createLogisticRegressionLessonState(1),
      serverProject,
    );
    expect(pinnedFirstStage.stageIndex).toBe(1);

    const omittedStage = transitionLogisticRegressionLesson(
      createLogisticRegressionLessonState(),
      serverProject,
    );
    expect(omittedStage.stageIndex).toBe(4);

    const navigatedToSecond = transitionLogisticRegressionLesson(omittedStage, {
      type: "select-stage",
      stageIndex: 2,
    });
    const afterConflictReload = transitionLogisticRegressionLesson(
      navigatedToSecond,
      serverProject,
    );
    expect(afterConflictReload.stageIndex).toBe(2);
  });

  it("clears the pinned stage and opens the server's restart point on reset", () => {
    const loaded = transitionLogisticRegressionLesson(createLogisticRegressionLessonState(6), {
      type: "load-project",
      currentStage: 6,
      passedStages: [1, 2, 3, 4, 5],
      drafts: {},
    });
    expect(loaded.stageIndex).toBe(6);

    const reset = transitionLogisticRegressionLesson(loaded, {
      type: "load-project",
      currentStage: 3,
      passedStages: [1, 2],
      drafts: {},
      isReset: true,
    });
    expect(reset.stageIndex).toBe(3);
    expect(reset.pinnedStage).toBeNull();
    expect(isStageUnlocked(reset, 5)).toBe(false);
    expect(isStageUnlocked(reset, 6)).toBe(false);
  });
});
