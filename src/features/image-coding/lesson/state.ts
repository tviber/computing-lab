import { badgeToMask } from "../domain/badge.ts";
import { bitmaskFromBase64, bitmaskToBase64, cloneMask, setBit } from "../domain/bits.ts";
import { clampSide } from "../domain/downsample.ts";
import { officialBadge } from "../domain/fixtures.ts";
import { TO_PAPER, TONER_COUNT } from "../domain/palette.ts";
import {
  countOverrides,
  nnTable,
  sanitizeBits,
  sanitizeSubset,
  sanitizeTable,
} from "../domain/quantize.ts";
import {
  getCodingStage,
  IMAGE_CODING_STAGES,
  nextCodingStage,
  codingStageUnlocked,
} from "../domain/stages.ts";
import type { ImageCodingJudgeResult } from "../domain/protocol.ts";

export type { SaveStatus } from "../../../shared/lab/contracts.ts";
import {
  applySaveSyncAction,
  markSaveStatus,
  type SaveStatusByStage,
  type SaveSyncAction,
  type SyncConflictByStage,
} from "../../../shared/lab/saveStatus.ts";

export type StageDraft = {

  n: number | null;

  board: string;

  toners: number[];

  table: number[] | null;

  width: number | null;
  height: number | null;
  bits: 1 | 2 | 3 | null;
};

export type ImageCodingLessonState = {
  stageIndex: number;
  currentStage: number;
  passedStages: number[];
  freeNavigation: boolean;

  hydrated: boolean;
  drafts: Record<number, StageDraft>;
  conflictedLocalDrafts: Record<number, StageDraft>;
  draftRevisions: Record<number, number>;

  selectedPairKey: string | null;
  judgeOutcome: ImageCodingJudgeResult | null;
  saveStatusByStage: SaveStatusByStage;
  unresolvedSyncConflicts: SyncConflictByStage;
  message: string | null;
};

export type ImageCodingLessonAction =
  | {
      type: "load-project";
      currentStage: number;
      passedStages: number[];
      drafts: Record<number, StageDraft>;
      draftRevisions?: Record<number, number>;
      freeNavigation?: boolean;
      isReset?: boolean;
    }
  | { type: "select-stage"; stageIndex: number }
  | { type: "set-side"; n: number }
  | { type: "paint-cell"; x: number; y: number; value: 0 | 1 }
  | { type: "reset-board" }
  | { type: "toggle-toner"; index: number }
  | { type: "assign-override"; sourceIndex: number; target: number }
  | { type: "set-transfer"; width?: number; height?: number; bits?: 1 | 2 | 3 }
  | { type: "select-pair"; key: string | null }
  | { type: "judge-result"; outcome: ImageCodingJudgeResult }
  | SaveSyncAction<StageDraft>
  | { type: "dismiss-message" }
  | { type: "message"; text: string };

function emptyDraft(): StageDraft {
  return { n: null, board: "", toners: [], table: null, width: null, height: null, bits: null };
}

export function draftOf(state: ImageCodingLessonState, stageIndex = state.stageIndex): StageDraft {
  return state.drafts[stageIndex] ?? emptyDraft();
}

export function stageOf(state: ImageCodingLessonState) {
  return getCodingStage(state.stageIndex);
}

export function isStageUnlocked(state: ImageCodingLessonState, stageIndex: number): boolean {
  return (
    Boolean(getCodingStage(stageIndex)) &&
    (state.freeNavigation || codingStageUnlocked(state.passedStages, stageIndex))
  );
}

export function createImageCodingLessonState(
  stageIndex = 1,
  freeNavigation = false,
): ImageCodingLessonState {
  return {
    stageIndex,
    currentStage: stageIndex,
    passedStages: [],
    freeNavigation,
    hydrated: false,
    drafts: {},
    conflictedLocalDrafts: {},
    draftRevisions: {},
    selectedPairKey: null,
    judgeOutcome: null,
    saveStatusByStage: {},
    unresolvedSyncConflicts: {},
    message: null,
  };
}

export function boardMaskOf(draft: StageDraft) {
  if (!draft.board) return badgeToMask(officialBadge());
  return bitmaskFromBase64(16, 16, draft.board) ?? badgeToMask(officialBadge());
}

function withDraft(
  state: ImageCodingLessonState,
  draft: StageDraft,
  options: { clearJudgement?: boolean } = {},
): ImageCodingLessonState {
  return {
    ...state,
    drafts: { ...state.drafts, [state.stageIndex]: draft },
    saveStatusByStage: markSaveStatus(state.saveStatusByStage, state.stageIndex, "dirty"),
    judgeOutcome: options.clearJudgement === false ? state.judgeOutcome : null,
  };
}

function clampedStage(candidate: number): number {
  return getCodingStage(candidate) ? candidate : IMAGE_CODING_STAGES.length;
}

function stageAfterLoad(
  state: ImageCodingLessonState,
  action: { currentStage: number; passedStages: number[]; isReset?: boolean },
  freeNavigation: boolean,
): number {
  if (action.isReset) return clampedStage(action.currentStage);
  if (!state.hydrated) {
    const target = action.currentStage;
    const enterable =
      Boolean(getCodingStage(target)) &&
      (freeNavigation || codingStageUnlocked(action.passedStages, target));
    return enterable ? target : 1;
  }
  const candidate = freeNavigation
    ? state.stageIndex !== 1 && getCodingStage(state.stageIndex)
      ? state.stageIndex
      : action.currentStage
    : codingStageUnlocked(action.passedStages, state.stageIndex)
      ? state.stageIndex
      : action.currentStage;
  return clampedStage(candidate);
}

export function transitionImageCodingLesson(
  state: ImageCodingLessonState,
  action: ImageCodingLessonAction,
): ImageCodingLessonState {
  switch (action.type) {
    case "load-project": {
      const draftRevisions: Record<number, number> = {};
      for (const [key, revision] of Object.entries(action.draftRevisions ?? {})) {
        draftRevisions[Number(key)] = revision;
      }
      const drafts: Record<number, StageDraft> = {};
      for (const [key, draft] of Object.entries(action.drafts)) {
        drafts[Number(key)] = sanitizeDraft(draft);
      }
      const freeNavigation = action.freeNavigation ?? state.freeNavigation;
      const stageIndex = stageAfterLoad(state, action, freeNavigation);
      return {
        ...state,
        freeNavigation,
        hydrated: true,
        stageIndex,
        currentStage: action.currentStage,
        passedStages: action.passedStages,
        drafts,
        conflictedLocalDrafts: {},
        draftRevisions,
        selectedPairKey: null,
        saveStatusByStage: {},
        unresolvedSyncConflicts: {},
        judgeOutcome: null,
        message: action.isReset ? null : state.message,
      };
    }

    case "select-stage": {
      if (!isStageUnlocked(state, action.stageIndex)) return state;
      return {
        ...state,
        stageIndex: action.stageIndex,
        selectedPairKey: null,
        judgeOutcome: null,
      };
    }

    case "set-side": {
      const n = clampSide(action.n);
      if (n === null) return state;
      return withDraft(state, { ...draftOf(state), n });
    }

    case "paint-cell": {
      if (action.x < 0 || action.y < 0 || action.x > 15 || action.y > 15) return state;
      const draft = draftOf(state);
      const mask = cloneMask(boardMaskOf(draft));
      setBit(mask, action.x, action.y, action.value);
      return withDraft(state, { ...draft, board: bitmaskToBase64(mask) });
    }

    case "reset-board":
      return withDraft(state, { ...draftOf(state), board: "" });

    case "toggle-toner": {
      if (!Number.isInteger(action.index) || action.index < 0 || action.index >= TONER_COUNT) {
        return state;
      }
      const draft = draftOf(state);
      const next = draft.toners.includes(action.index)
        ? draft.toners.filter((index) => index !== action.index)
        : [...draft.toners, action.index].sort((left, right) => left - right);
      return withDraft(state, { ...draft, toners: next });
    }

    case "assign-override": {
      const stage = stageOf(state);
      if (!stage?.fixedLoadout) return state;
      if (!Number.isInteger(action.sourceIndex) || action.sourceIndex < 0) return state;
      if (action.sourceIndex >= 8) return state;
      const allowed = [...stage.fixedLoadout, TO_PAPER];
      if (!allowed.includes(action.target)) return state;
      const draft = draftOf(state);
      const current = draft.table ?? nnTable(stage.fixedLoadout);
      const next = [...current];
      next[action.sourceIndex] = action.target;
      const budget = stage.overrideBudget ?? 0;
      if (countOverrides(next, nnTable(stage.fixedLoadout)) > budget) return state;
      return withDraft(state, { ...draft, table: next });
    }

    case "set-transfer": {
      const draft = draftOf(state);
      const width = action.width === undefined ? draft.width : clampSide(action.width);
      const height = action.height === undefined ? draft.height : clampSide(action.height);
      const bits = action.bits === undefined ? draft.bits : sanitizeBits(action.bits);
      if (action.width !== undefined && width === null) return state;
      if (action.height !== undefined && height === null) return state;
      if (action.bits !== undefined && bits === null) return state;
      return withDraft(state, { ...draft, width, height, bits });
    }

    case "select-pair":
      return { ...state, selectedPairKey: action.key };

    case "judge-result":
      return {
        ...state,
        judgeOutcome: action.outcome,
        passedStages: action.outcome.passedStages,
        currentStage: nextCodingStage(action.outcome.passedStages),
      };

    case "mark-saving":
    case "mark-saved":
    case "mark-save-error":
    case "mark-save-sync-error":
    case "resolve-save-conflict":
    case "restore-conflict-draft":
    case "discard-conflict-draft":
      return applySaveSyncAction(state, action, {
        sanitizeDraft: (_stageIndex, raw) => sanitizeDraft(raw),
        onConflict: (next, stageIndex) => ({
          ...next,
          selectedPairKey: stageIndex === next.stageIndex ? null : next.selectedPairKey,
          judgeOutcome: stageIndex === next.stageIndex ? null : next.judgeOutcome,
        }),
        onRestore: (next, stageIndex) => ({
          ...next,
          judgeOutcome: stageIndex === next.stageIndex ? null : next.judgeOutcome,
        }),
      });

    case "dismiss-message":
      return { ...state, message: null };

    case "message":
      return { ...state, message: action.text };

    default:
      return state;
  }
}

export function sanitizeDraft(raw: unknown): StageDraft {
  if (!raw || typeof raw !== "object") return emptyDraft();
  const { n, board, toners, table, width, height, bits } = raw as {
    n?: unknown;
    board?: unknown;
    toners?: unknown;
    table?: unknown;
    width?: unknown;
    height?: unknown;
    bits?: unknown;
  };
  const cleanTable =
    Array.isArray(table) && table.length === 8 ? (sanitizeTable(table) ?? null) : null;
  return {
    n: clampSide(n),
    board:
      typeof board === "string" && board.length <= 64 && bitmaskFromBase64(16, 16, board) !== null
        ? board
        : "",
    toners: (sanitizeSubset(toners) ?? []).slice(0, TONER_COUNT),
    table: cleanTable,
    width: clampSide(width),
    height: clampSide(height),
    bits: sanitizeBits(bits),
  };
}
