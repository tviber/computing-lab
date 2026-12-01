/**
 * Lesson reducer for 《极限传图》.
 *
 * One page, one draft type, one reducer: all five stages share `StageDraft` and
 * the same eight save-sync actions, so autosave/conflict/reset behave exactly
 * like the other data labs without a second copy of that machinery.
 *
 * Every mutating action clamps its inputs here (never in the UI) and clears the
 * previous verdict, because a changed draft means the last judge no longer
 * describes what is on screen.
 */

import { badgeToMask, type BadgeImage } from "../domain/badge.ts";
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
  markSaveStatus,
  markSyncConflict,
  statusForStage,
  type SaveStatusByStage,
  type SyncConflictByStage,
} from "../../../shared/lab/saveStatus.ts";

/** Everything the five stages need from one student across visits. */
export type StageDraft = {
  /** Stage 1: square side, null = not chosen yet. */
  n: number | null;
  /** Stage 2: base64 16×16 board; "" = untouched official artwork. */
  board: string;
  /** Stage 3: loaded cartridge indices. */
  toners: number[];
  /** Stage 4: hand-written mapping table; null = printer default. */
  table: number[] | null;
  /** Stage 5: transfer width, height and colour depth. */
  width: number | null;
  height: number | null;
  bits: 1 | 2 | 3 | null;
};

export type ImageCodingLessonState = {
  stageIndex: number;
  currentStage: number;
  passedStages: number[];
  freeNavigation: boolean;
  /**
   * Whether a project payload has already landed once. The first payload decides
   * the landing stage (so a refresh without `?stage=` resumes the server's
   * `currentStage`); every later payload must leave the student where they are.
   */
  hydrated: boolean;
  drafts: Record<number, StageDraft>;
  conflictedLocalDrafts: Record<number, StageDraft>;
  draftRevisions: Record<number, number>;
  /** Stage-1 inspector: which colliding pair the student is looking at. */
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
  | { type: "mark-saving"; stageIndex: number }
  | { type: "mark-saved"; stageIndex: number; revision?: number }
  | { type: "mark-save-error"; stageIndex: number }
  | { type: "mark-save-sync-error"; stageIndex: number }
  | { type: "resolve-save-conflict"; stageIndex: number; draft?: StageDraft; revision?: number }
  | { type: "restore-conflict-draft"; stageIndex: number }
  | { type: "discard-conflict-draft"; stageIndex: number }
  | { type: "dismiss-message" }
  | { type: "message"; text: string };

export function emptyDraft(): StageDraft {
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

/** The board the stage-2 editor shows: the official artwork until first edit. */
export function boardMaskOf(draft: StageDraft) {
  if (!draft.board) return badgeToMask(officialBadge());
  return bitmaskFromBase64(16, 16, draft.board) ?? badgeToMask(officialBadge());
}

/** Stage 2's working badge: official artwork with the student's edits applied. */
export function boardBadgeOf(draft: StageDraft): BadgeImage {
  const official = officialBadge();
  if (!draft.board) return official;
  const mask = bitmaskFromBase64(16, 16, draft.board);
  if (!mask) return official;
  const cells = new Uint8Array(official.cells.length);
  for (let i = 0; i < cells.length; i += 1) {
    // Keep the official colours wherever the student left the ink pattern alone,
    // and paint new ink with the frame ink so the canvas stays legible.
    const ink = mask.cells[i] === 1;
    cells[i] = ink ? official.cells[i] || 1 : 0;
  }
  return { width: official.width, height: official.height, cells };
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

/** A stage number that is guaranteed to name a real stage. */
function clampedStage(candidate: number): number {
  return getCodingStage(candidate) ? candidate : IMAGE_CODING_STAGES.length;
}

/**
 * Which stage the page shows once a project payload arrives.
 *
 * The *first* payload after mount decides the landing stage, and it has to come
 * from the server: a student who passed stage 1 and refreshed the page (no
 * `?stage=` in the URL) must land back on stage 2, not on stage 1. The local
 * `stageIndex` starts at 1 — always unlocked — so trusting it on hydration
 * silently discarded `currentStage`.
 *
 * Later payloads (autosave echoes, conflict reloads) must not yank the student
 * away from the stage they are working on, so the local index wins there.
 */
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
        drafts: { ...state.drafts, [action.stageIndex]: sanitizeDraft(action.draft ?? {}) },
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
        selectedPairKey: action.stageIndex === state.stageIndex ? null : state.selectedPairKey,
        judgeOutcome: action.stageIndex === state.stageIndex ? null : state.judgeOutcome,
      };
    }

    case "restore-conflict-draft": {
      const backup = state.conflictedLocalDrafts[action.stageIndex];
      if (backup === undefined) return state;
      const conflictedLocalDrafts = { ...state.conflictedLocalDrafts };
      delete conflictedLocalDrafts[action.stageIndex];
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
        judgeOutcome: action.stageIndex === state.stageIndex ? null : state.judgeOutcome,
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

    default:
      return state;
  }
}

/** Clamps any stored draft back into the legal domain (used on load/reload). */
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
