/**
 * Reducer checks for the cross-stage wiring: stage 4's draft seeds from
 * the stage-2/3 work, and a judge result refreshes aiOrders plus the
 * per-stage run summaries (a stage-3 pass must unlock stage 4 without a
 * page reload).
 */

import { describe, expect, it } from "vitest";
import type { LunchJudgeResult } from "../domain/protocol.ts";
import {
  createLunchLessonState,
  draftOf,
  transitionLunchLesson,
  type LunchLessonState,
} from "./state.ts";

const PRIORITY_TABLE = Array.from({ length: 124 }, () => 1);

function stateWithDrafts(overrides: Partial<LunchLessonState> = {}): LunchLessonState {
  return {
    ...createLunchLessonState(3),
    passedStages: [1, 2],
    drafts: {
      2: { code: "return A", assignment: Array(24).fill("wait") },
      3: { code: "def priority(u, w, c): return u", priority: PRIORITY_TABLE },
    },
    ...overrides,
  };
}

function outcome(partial: Partial<LunchJudgeResult>): LunchJudgeResult {
  return {
    score: 0,
    total: 0,
    passed: false,
    testSummary: { kind: "queue", onTime: 0, total: 12 },
    submissionId: "s1",
    currentStage: 3,
    passedStages: [1, 2],
    unlockedComponent: null,
    aiOrders: null,
    ...partial,
  };
}

describe("draftOf stage-4 seeding", () => {
  it("carries assignCode from stage 2 and queue code+table from stage 3", () => {
    const draft = draftOf(stateWithDrafts(), 4);
    expect(draft).toEqual({
      assignCode: "return A",
      assignment: Array(24).fill("wait"),
      queueCode: "def priority(u, w, c): return u",
      priority: PRIORITY_TABLE,
    });
  });

  it("returns an empty combined draft when earlier stages have no drafts", () => {
    const draft = draftOf(createLunchLessonState(4), 4);
    expect(draft).toEqual({ assignCode: "", assignment: null, queueCode: "", priority: null });
  });
});

describe("upstream rules refresh dinner", () => {
  it("updates only the edited rule, marks dinner dirty and invalidates its stale compilation", () => {
    const initial = stateWithDrafts({
      stageIndex: 2,
      drafts: {
        2: { code: "old stove", assignment: Array(24).fill("A") },
        3: { code: "priority", priority: PRIORITY_TABLE },
        4: {
          assignCode: "dinner override",
          assignment: Array(24).fill("B"),
          queueCode: "dinner priority",
          priority: PRIORITY_TABLE,
        },
      },
    });
    const edited = transitionLunchLesson(initial, {
      type: "update-intake",
      draft: { code: "new stove", assignment: null },
    });
    expect(draftOf(edited, 4)).toEqual({
      assignCode: "new stove",
      assignment: null,
      queueCode: "dinner priority",
      priority: PRIORITY_TABLE,
    });
    expect(edited.saveStatusByStage[4]).toBe("dirty");
    const queueEdited = transitionLunchLesson(
      { ...edited, stageIndex: 3 },
      { type: "update-queue", draft: { code: "new priority", priority: null } },
    );
    expect(draftOf(queueEdited, 4)).toEqual({
      assignCode: "new stove",
      assignment: null,
      queueCode: "new priority",
      priority: null,
    });
  });
});

describe("manual stage draft", () => {
  it("sanitizes a replayable timeline and drops malformed actions", () => {
    const state = transitionLunchLesson(createLunchLessonState(1), {
      type: "update-manual",
      draft: {
        actions: [
          { at: 30, type: "serve", id: 2 },
          { at: 30, type: "cook", id: 2, station: 1 },
          { at: -1, type: "serve", id: 1 },
          { at: 10, type: "cook", id: 3, station: 4 as 0 | 1 },
        ],
      },
    });
    expect(draftOf(state, 1)).toEqual({
      actions: [
        { at: 30, type: "serve", id: 2 },
        { at: 30, type: "cook", id: 2, station: 1 },
      ],
    });
  });
});

describe("judge-result", () => {
  it("fills missing persisted summaries with nulls instead of dropping stage keys", () => {
    const next = transitionLunchLesson(createLunchLessonState(1), {
      type: "load-project",
      currentStage: 2,
      passedStages: [1],
      drafts: {},
      runSummaries: {
        manual: {
          kind: "manual",
          delivered: 8,
          onTime: 7,
          late: 1,
          lost: 0,
          mistakes: 0,
          bestCombo: 5,
          score: 1000,
          total: 13,
          terminal: true,
          stars: 1,
          urgentOnTime: 2,
          urgentTotal: 3,
          strategyNotes: [],
        },
      },
    });
    expect(next.runSummaries).toEqual({
      manual: expect.objectContaining({ kind: "manual", onTime: 7 }),
      intake: null,
      queue: null,
      final: null,
      delivery: null,
      prep: null,
    });
  });

  it("ships stage-4 orders with a stage-3 pass so no reload is needed", () => {
    const orders = [{ id: "F01", request: "3号桌牛肉面" }];
    const next = transitionLunchLesson(stateWithDrafts(), {
      type: "judge-result",
      outcome: outcome({
        passed: true,
        passedStages: [1, 2, 3],
        currentStage: 4,
        aiOrders: orders,
      }),
    });
    expect(next.aiOrders).toEqual(orders);
    expect(next.passedStages).toEqual([1, 2, 3]);
  });

  it("keeps aiOrders null while stage 4 stays locked", () => {
    const next = transitionLunchLesson(stateWithDrafts(), {
      type: "judge-result",
      outcome: outcome({ passed: false }),
    });
    expect(next.aiOrders).toBeNull();
  });

  it("slots the fresh summary into runSummaries so stage nav keeps it", () => {
    const summary = { kind: "queue" as const, onTime: 12, total: 12 };
    const state = transitionLunchLesson(stateWithDrafts(), {
      type: "judge-result",
      outcome: outcome({ passed: true, passedStages: [1, 2, 3], testSummary: summary }),
    });
    expect(state.runSummaries.queue).toEqual(summary);
    const away = transitionLunchLesson(state, { type: "select-stage", stageIndex: 4 });
    const back = transitionLunchLesson(away, { type: "select-stage", stageIndex: 3 });
    expect(back.runSummaries.queue).toEqual(summary);
  });

  it("locks all six core stages despite freeNavigation and resets to stage 1 on isReset", () => {
    let staff = transitionLunchLesson(createLunchLessonState(1), {
      type: "load-project",
      currentStage: 1,
      passedStages: [],
      drafts: { 2: { code: "return A", assignment: null } },
      aiOrders: [{ id: "F01", request: "牛肉面" }],
      freeNavigation: true,
    });
    staff = transitionLunchLesson(staff, { type: "select-stage", stageIndex: 6 });
    expect(staff.stageIndex).toBe(1);
    staff = transitionLunchLesson(
      { ...staff, passedStages: [1, 2, 3, 4, 5] },
      { type: "select-stage", stageIndex: 6 },
    );
    expect(staff.stageIndex).toBe(6);
    expect(transitionLunchLesson(staff, { type: "select-stage", stageIndex: 7 })).toBe(staff);

    const reset = transitionLunchLesson(staff, {
      type: "load-project",
      currentStage: 1,
      passedStages: [],
      drafts: {},
      aiOrders: [{ id: "F01", request: "牛肉面" }],
      freeNavigation: true,
      isReset: true,
    });
    expect(reset.stageIndex).toBe(1);
    expect(reset.freeNavigation).toBe(true);
    expect(draftOf(reset, 2)).toEqual({ code: "", assignment: null });
    expect(reset.judgeOutcome).toBeNull();
  });
});
