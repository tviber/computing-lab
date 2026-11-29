import type { SaveStatus } from "../../../shared/lab/contracts.ts";
import {
  markSaveStatus,
  markSyncConflict,
  statusForStage,
  type SaveStatusByStage,
  type SyncConflictByStage,
} from "../../../shared/lab/saveStatus.ts";
import { MAX_CODE_CHARS } from "../domain/priority.ts";
import type {
  FullAutoDraft,
  StoveDraft,
  CompensateDraft,
  LunchDraft,
  LunchJudgeResult,
  LunchProjectExtras,
  LunchTestSummary,
  ManualShiftAction,
  ManualShiftDraft,
  QueueDraft,
} from "../domain/protocol.ts";
import { checkStoveTable } from "../domain/stove.ts";
import {
  getLunchStage,
  LUNCH_STAGES,
  lunchStageUnlocked,
  nextLunchStage,
  type LunchStageDef,
} from "../domain/stages.ts";
import { checkCompensateTable } from "../domain/compensate.ts";
import { sanitizePriorityTable } from "../domain/priority.ts";
import { MANUAL_RUSH_DURATION } from "../domain/rushGame.ts";

export type { SaveStatus };

export type LunchLessonState = {
  stageIndex: number;
  currentStage: number;
  passedStages: number[];
  freeNavigation: boolean;
  drafts: Record<number, LunchDraft>;
  conflictedLocalDrafts: Record<number, LunchDraft>;
  draftRevisions: Record<number, number>;
  judgeOutcome: LunchJudgeResult | null;
  runSummaries: LunchProjectExtras["runSummaries"];
  aiOrders: LunchProjectExtras["aiOrders"];
  saveStatusByStage: SaveStatusByStage;
  unresolvedSyncConflicts: SyncConflictByStage;
  message: string | null;
};

export type LunchLessonAction =
  | {
      type: "load-project";
      currentStage: number;
      passedStages: number[];
      drafts: Record<number, LunchDraft>;
      draftRevisions?: Record<number, number>;
      runSummaries?: Partial<LunchProjectExtras["runSummaries"]>;
      aiOrders?: LunchProjectExtras["aiOrders"];
      freeNavigation?: boolean;
      isReset?: boolean;
    }
  | { type: "select-stage"; stageIndex: number }
  | { type: "update-manual"; draft: ManualShiftDraft }
  | { type: "update-intake"; draft: StoveDraft }
  | { type: "update-queue"; draft: QueueDraft }
  | { type: "update-final"; draft: FullAutoDraft }
  | { type: "update-compensate"; draft: CompensateDraft }
  | { type: "judge-result"; outcome: LunchJudgeResult }
  | { type: "mark-saving"; stageIndex: number }
  | { type: "mark-saved"; stageIndex: number; revision?: number }
  | { type: "mark-save-error"; stageIndex: number }
  | { type: "mark-save-sync-error"; stageIndex: number }
  | { type: "resolve-save-conflict"; stageIndex: number; draft?: LunchDraft; revision?: number }
  | { type: "restore-conflict-draft"; stageIndex: number }
  | { type: "discard-conflict-draft"; stageIndex: number }
  | { type: "dismiss-message" }
  | { type: "message"; text: string };

export function stageOf(state: LunchLessonState): LunchStageDef | undefined {
  return getLunchStage(state.stageIndex);
}

export function isStageUnlocked(state: LunchLessonState, stageIndex: number): boolean {
  return (
    Boolean(getLunchStage(stageIndex)) &&
    (state.freeNavigation || lunchStageUnlocked(state.passedStages, stageIndex))
  );
}

export function emptyManualDraft(): ManualShiftDraft {
  return { actions: [] };
}

export function emptyStoveDraft(): StoveDraft {
  return { code: "", assignment: null };
}

export function emptyQueueDraft(): QueueDraft {
  return { code: "", priority: null };
}

export function emptyFullAutoDraft(): FullAutoDraft {
  return { assignCode: "", assignment: null, queueCode: "", priority: null };
}

function codeOf(raw: unknown): string {
  return typeof raw === "string" ? raw.slice(0, MAX_CODE_CHARS) : "";
}

export function draftOf(state: LunchLessonState, stageIndex = state.stageIndex): LunchDraft {
  const stored = state.drafts[stageIndex];
  if (stored !== undefined) return stored;
  if (stageIndex === 1) return emptyManualDraft();
  if (stageIndex === 2) return emptyStoveDraft();
  if (stageIndex === 3) return emptyQueueDraft();
  if (stageIndex === 5) return emptyCompensateDraft();
  const intake = sanitizeLunchDraft(2, state.drafts[2] ?? {}) as StoveDraft;
  const queue = sanitizeLunchDraft(3, state.drafts[3] ?? {}) as QueueDraft;
  return {
    ...emptyFullAutoDraft(),
    assignCode: intake.code,
    assignment: intake.assignment,
    queueCode: queue.code,
    priority: queue.priority,
  };
}

function sanitizeManualAction(raw: unknown): ManualShiftAction | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (
    typeof record.at !== "number" ||
    !Number.isInteger(record.at) ||
    record.at < 0 ||
    record.at > MANUAL_RUSH_DURATION ||
    typeof record.id !== "number" ||
    !Number.isInteger(record.id) ||
    record.id < 1 ||
    record.id > 20
  ) {
    return null;
  }
  if (record.type === "cook") {
    if (record.station !== 0 && record.station !== 1) return null;
    return { at: record.at, type: "cook", id: record.id, station: record.station };
  }
  if (record.type === "serve") {
    return { at: record.at, type: record.type, id: record.id };
  }
  return null;
}

export function sanitizeManualDraft(raw: unknown): ManualShiftDraft {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return emptyManualDraft();
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.actions)) return emptyManualDraft();
  return {
    actions: record.actions
      .slice(0, 400)
      .map(sanitizeManualAction)
      .filter((action): action is ManualShiftAction => action !== null)
      .sort((left, right) => left.at - right.at),
  };
}

export function sanitizeStoveDraft(raw: unknown): StoveDraft {
  const draft = emptyStoveDraft();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return draft;
  const record = raw as Record<string, unknown>;
  draft.code = codeOf(record.code);
  draft.assignment = checkStoveTable(record.assignment).table;
  return draft;
}

export function sanitizeQueueDraft(raw: unknown): QueueDraft {
  const draft = emptyQueueDraft();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return draft;
  const record = raw as Record<string, unknown>;
  draft.code = codeOf(record.code);
  draft.priority = sanitizePriorityTable(record.priority);
  return draft;
}

export function sanitizeFullAutoDraft(raw: unknown): FullAutoDraft {
  const draft = emptyFullAutoDraft();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return draft;
  const record = raw as Record<string, unknown>;
  draft.assignCode = codeOf(record.assignCode);
  draft.assignment = checkStoveTable(record.assignment).table;
  draft.queueCode = codeOf(record.queueCode);
  draft.priority = sanitizePriorityTable(record.priority);
  return draft;
}

export function emptyCompensateDraft(): CompensateDraft {
  return { code: "", compensate: null };
}

export function sanitizeCompensateDraft(raw: unknown): CompensateDraft {
  const draft = emptyCompensateDraft();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return draft;
  const record = raw as Record<string, unknown>;
  draft.code = codeOf(record.code);
  draft.compensate = checkCompensateTable(record.compensate).table;
  return draft;
}

export function sanitizeLunchDraft(stageIndex: number, raw: unknown): LunchDraft {
  if (stageIndex === 1) return sanitizeManualDraft(raw);
  if (stageIndex === 2) return sanitizeStoveDraft(raw);
  if (stageIndex === 3) return sanitizeQueueDraft(raw);
  if (stageIndex === 5) return sanitizeCompensateDraft(raw);
  return sanitizeFullAutoDraft(raw);
}

function withDraft(state: LunchLessonState, draft: LunchDraft): LunchLessonState {
  return {
    ...state,
    drafts: {
      ...state.drafts,
      [state.stageIndex]: sanitizeLunchDraft(state.stageIndex, draft),
    },
    saveStatusByStage: markSaveStatus(state.saveStatusByStage, state.stageIndex, "dirty"),
    judgeOutcome: null,
  };
}

/** Editing an upstream rule refreshes the combined restaurant, including stale compiled tables. */
function withUpstreamRule(
  state: LunchLessonState,
  draft: StoveDraft | QueueDraft,
): LunchLessonState {
  const final = sanitizeFullAutoDraft(draftOf(state, 4));
  const next = withDraft(state, draft);
  const combined =
    state.stageIndex === 2
      ? {
          ...final,
          assignCode: sanitizeStoveDraft(draft).code,
          assignment: sanitizeStoveDraft(draft).assignment,
        }
      : {
          ...final,
          queueCode: sanitizeQueueDraft(draft).code,
          priority: sanitizeQueueDraft(draft).priority,
        };
  return {
    ...next,
    drafts: { ...next.drafts, 4: combined },
    saveStatusByStage: markSaveStatus(next.saveStatusByStage, 4, "dirty"),
    runSummaries: { ...next.runSummaries, final: null, compensate: null },
  };
}

export function createLunchLessonState(stageIndex = 1, freeNavigation = false): LunchLessonState {
  return {
    stageIndex,
    currentStage: stageIndex,
    passedStages: [],
    freeNavigation,
    drafts: {},
    conflictedLocalDrafts: {},
    draftRevisions: {},
    judgeOutcome: null,
    runSummaries: { manual: null, intake: null, queue: null, final: null, compensate: null },
    aiOrders: null,
    saveStatusByStage: {},
    unresolvedSyncConflicts: {},
    message: null,
  };
}

const SUMMARY_KEY_BY_KIND: Partial<
  Record<LunchTestSummary["kind"], keyof LunchProjectExtras["runSummaries"]>
> = {
  manual: "manual",
  stove: "intake",
  queue: "queue",
  final: "final",
  compensate: "compensate",
};

export function transitionLunchLesson(
  state: LunchLessonState,
  action: LunchLessonAction,
): LunchLessonState {
  switch (action.type) {
    case "load-project": {
      const draftRevisions: Record<number, number> = {};
      for (const [key, rev] of Object.entries(action.draftRevisions ?? {})) {
        draftRevisions[Number(key)] = rev;
      }
      const drafts: Record<number, LunchDraft> = {};
      for (const [key, draft] of Object.entries(action.drafts)) {
        const stageIndex = Number(key);
        drafts[stageIndex] = sanitizeLunchDraft(stageIndex, draft);
      }
      const freeNavigation = action.freeNavigation ?? state.freeNavigation;
      const candidate = action.isReset
        ? action.currentStage
        : freeNavigation
          ? action.currentStage
          : lunchStageUnlocked(action.passedStages, action.currentStage)
            ? action.currentStage
            : lunchStageUnlocked(action.passedStages, state.stageIndex)
              ? state.stageIndex
              : 1;
      const stageIndex = getLunchStage(candidate) ? candidate : LUNCH_STAGES.length;
      return {
        ...state,
        freeNavigation,
        stageIndex,
        currentStage: action.currentStage,
        passedStages: action.passedStages,
        drafts,
        conflictedLocalDrafts: {},
        draftRevisions,
        saveStatusByStage: {},
        unresolvedSyncConflicts: {},
        judgeOutcome: null,
        message: action.isReset ? null : state.message,
        runSummaries: {
          manual: null,
          intake: null,
          queue: null,
          final: null,
          compensate: null,
          ...(action.runSummaries ?? {}),
        },
        aiOrders: action.aiOrders ?? null,
      };
    }

    case "select-stage": {
      if (!isStageUnlocked(state, action.stageIndex)) return state;
      return { ...state, stageIndex: action.stageIndex, judgeOutcome: null };
    }

    case "update-manual":
      return state.stageIndex === 1 ? withDraft(state, action.draft) : state;
    case "update-intake":
      return state.stageIndex === 2 ? withUpstreamRule(state, action.draft) : state;
    case "update-queue":
      return state.stageIndex === 3 ? withUpstreamRule(state, action.draft) : state;
    case "update-final":
      return state.stageIndex === 4 ? withDraft(state, action.draft) : state;
    case "update-compensate":
      return {
        ...state,
        drafts: { ...state.drafts, 5: sanitizeCompensateDraft(action.draft) },
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, 5, "dirty"),
        judgeOutcome: null,
      };

    case "judge-result": {
      const summaryKey = SUMMARY_KEY_BY_KIND[action.outcome.testSummary.kind];
      return {
        ...state,
        judgeOutcome: action.outcome,
        passedStages: action.outcome.passedStages,
        currentStage: nextLunchStage(action.outcome.passedStages),
        aiOrders: action.outcome.aiOrders ?? state.aiOrders,
        runSummaries: summaryKey
          ? { ...state.runSummaries, [summaryKey]: action.outcome.testSummary }
          : state.runSummaries,
      };
    }

    case "mark-saving":
      return {
        ...state,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, action.stageIndex, "saving"),
      };
    case "mark-saved": {
      if (statusForStage(state.saveStatusByStage, action.stageIndex) !== "saving") return state;
      return {
        ...state,
        draftRevisions:
          typeof action.revision === "number"
            ? { ...state.draftRevisions, [action.stageIndex]: action.revision }
            : state.draftRevisions,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, action.stageIndex, "saved"),
      };
    }
    case "mark-save-error":
      if (statusForStage(state.saveStatusByStage, action.stageIndex) !== "saving") return state;
      return {
        ...state,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, action.stageIndex, "error"),
      };

    case "mark-save-sync-error": {
      const status = statusForStage(state.saveStatusByStage, action.stageIndex);
      if (status !== "saving" && status !== "dirty" && status !== "sync-error") return state;
      return {
        ...state,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, action.stageIndex, "sync-error"),
        unresolvedSyncConflicts: markSyncConflict(
          state.unresolvedSyncConflicts,
          action.stageIndex,
          true,
        ),
      };
    }

    case "resolve-save-conflict": {
      const status = statusForStage(state.saveStatusByStage, action.stageIndex);
      if (status !== "saving" && status !== "dirty" && status !== "sync-error") return state;
      const conflictedLocalDrafts = { ...state.conflictedLocalDrafts };
      const localDraft = state.drafts[action.stageIndex];
      if (localDraft !== undefined) conflictedLocalDrafts[action.stageIndex] = localDraft;
      return {
        ...state,
        drafts: {
          ...state.drafts,
          [action.stageIndex]: sanitizeLunchDraft(action.stageIndex, action.draft ?? {}),
        },
        conflictedLocalDrafts,
        unresolvedSyncConflicts: markSyncConflict(
          state.unresolvedSyncConflicts,
          action.stageIndex,
          false,
        ),
        draftRevisions:
          typeof action.revision === "number"
            ? { ...state.draftRevisions, [action.stageIndex]: action.revision }
            : state.draftRevisions,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, action.stageIndex, "conflict"),
        judgeOutcome: action.stageIndex === state.stageIndex ? null : state.judgeOutcome,
      };
    }

    case "restore-conflict-draft": {
      const backup = state.conflictedLocalDrafts[action.stageIndex];
      if (backup === undefined) return state;
      const conflictedLocalDrafts = { ...state.conflictedLocalDrafts };
      delete conflictedLocalDrafts[action.stageIndex];
      const isCurrent = action.stageIndex === state.stageIndex;
      return {
        ...state,
        drafts: { ...state.drafts, [action.stageIndex]: backup },
        conflictedLocalDrafts,
        unresolvedSyncConflicts: markSyncConflict(
          state.unresolvedSyncConflicts,
          action.stageIndex,
          false,
        ),
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, action.stageIndex, "dirty"),
        judgeOutcome: isCurrent ? null : state.judgeOutcome,
      };
    }
    case "discard-conflict-draft": {
      if (state.conflictedLocalDrafts[action.stageIndex] === undefined) return state;
      const conflictedLocalDrafts = { ...state.conflictedLocalDrafts };
      delete conflictedLocalDrafts[action.stageIndex];
      const status = statusForStage(state.saveStatusByStage, action.stageIndex);
      return {
        ...state,
        conflictedLocalDrafts,
        unresolvedSyncConflicts: markSyncConflict(
          state.unresolvedSyncConflicts,
          action.stageIndex,
          false,
        ),
        saveStatusByStage:
          status === "conflict"
            ? markSaveStatus(state.saveStatusByStage, action.stageIndex, "saved")
            : state.saveStatusByStage,
      };
    }
    case "dismiss-message":
      return { ...state, message: null };
    case "message":
      return { ...state, message: action.text };
  }
}
