import type { SaveStatus } from "./contracts.ts";

export type SaveStatusByStage = Readonly<Partial<Record<number, SaveStatus>>>;
export type SyncConflictByStage = Readonly<Partial<Record<number, true>>>;

export function statusForStage(map: SaveStatusByStage, stageIndex: number): SaveStatus {
  return map[stageIndex] ?? "idle";
}

export function markSaveStatus(
  map: SaveStatusByStage,
  stageIndex: number,
  status: SaveStatus,
): SaveStatusByStage {
  if (status === "idle") {
    if (map[stageIndex] === undefined) return map;
    const next = { ...map };
    delete next[stageIndex];
    return next;
  }
  if (map[stageIndex] === status) return map;
  return { ...map, [stageIndex]: status };
}

export function syncConflictForStage(map: SyncConflictByStage, stageIndex: number): boolean {
  return map[stageIndex] === true;
}

export function markSyncConflict(
  map: SyncConflictByStage,
  stageIndex: number,
  pending: boolean,
): SyncConflictByStage {
  if (!pending) {
    if (map[stageIndex] === undefined) return map;
    const next = { ...map };
    delete next[stageIndex];
    return next;
  }
  if (map[stageIndex] === true) return map;
  return { ...map, [stageIndex]: true };
}

export type SaveSyncAction<TDraft = unknown> =
  | { type: "mark-saving"; stageIndex: number }
  | { type: "mark-saved"; stageIndex: number; revision?: number }
  | { type: "mark-save-error"; stageIndex: number }
  | { type: "mark-save-sync-error"; stageIndex: number }
  | { type: "resolve-save-conflict"; stageIndex: number; draft?: TDraft; revision?: number }
  | { type: "restore-conflict-draft"; stageIndex: number }
  | { type: "discard-conflict-draft"; stageIndex: number };

export type SaveSyncState<TDraft> = {
  stageIndex: number;
  drafts: Record<number, TDraft>;
  draftRevisions: Record<number, number>;
  saveStatusByStage: SaveStatusByStage;
  unresolvedSyncConflicts: SyncConflictByStage;
  conflictedLocalDrafts: Partial<Record<number, TDraft>>;
};

export function applySaveSyncAction<TState extends SaveSyncState<TDraft>, TDraft>(
  state: TState,
  action: SaveSyncAction<unknown>,
  opts: {
    sanitizeDraft: (stageIndex: number, raw: unknown) => TDraft;
    strictGuards?: boolean;
    clearConflictOnSaved?: boolean;
    onConflict?: (next: TState, stageIndex: number) => TState;
    onRestore?: (next: TState, stageIndex: number) => TState;
  },
): TState {
  const { stageIndex } = action;
  const strict = opts.strictGuards ?? true;
  const status = statusForStage(state.saveStatusByStage, stageIndex);

  switch (action.type) {
    case "mark-saving":
      return {
        ...state,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, stageIndex, "saving"),
      };
    case "mark-saved":
      if (status !== "saving") return state;
      return {
        ...state,
        draftRevisions:
          typeof action.revision === "number"
            ? { ...state.draftRevisions, [stageIndex]: action.revision }
            : state.draftRevisions,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, stageIndex, "saved"),
        ...(opts.clearConflictOnSaved
          ? {
              unresolvedSyncConflicts: markSyncConflict(
                state.unresolvedSyncConflicts,
                stageIndex,
                false,
              ),
            }
          : {}),
      };
    case "mark-save-error":
      if (strict && status !== "saving") return state;
      return {
        ...state,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, stageIndex, "error"),
      };
    case "mark-save-sync-error":
      if (strict && status !== "saving" && status !== "dirty" && status !== "sync-error") {
        return state;
      }
      return {
        ...state,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, stageIndex, "sync-error"),
        unresolvedSyncConflicts: markSyncConflict(state.unresolvedSyncConflicts, stageIndex, true),
      };
    case "resolve-save-conflict": {
      if (status !== "saving" && status !== "dirty" && status !== "sync-error") return state;
      const conflictedLocalDrafts = { ...state.conflictedLocalDrafts };
      const localDraft = state.drafts[stageIndex];
      if (localDraft !== undefined) conflictedLocalDrafts[stageIndex] = localDraft;
      const next: TState = {
        ...state,
        drafts: {
          ...state.drafts,
          [stageIndex]: opts.sanitizeDraft(stageIndex, action.draft ?? {}),
        },
        conflictedLocalDrafts,
        unresolvedSyncConflicts: markSyncConflict(state.unresolvedSyncConflicts, stageIndex, false),
        draftRevisions:
          typeof action.revision === "number"
            ? { ...state.draftRevisions, [stageIndex]: action.revision }
            : state.draftRevisions,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, stageIndex, "conflict"),
      };
      return opts.onConflict ? opts.onConflict(next, stageIndex) : next;
    }
    case "restore-conflict-draft": {
      const backup = state.conflictedLocalDrafts[stageIndex];
      if (backup === undefined) return state;
      const conflictedLocalDrafts = { ...state.conflictedLocalDrafts };
      delete conflictedLocalDrafts[stageIndex];
      const next: TState = {
        ...state,
        drafts: { ...state.drafts, [stageIndex]: backup },
        conflictedLocalDrafts,
        unresolvedSyncConflicts: markSyncConflict(state.unresolvedSyncConflicts, stageIndex, false),
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, stageIndex, "dirty"),
      };
      return opts.onRestore ? opts.onRestore(next, stageIndex) : next;
    }
    case "discard-conflict-draft": {
      if (state.conflictedLocalDrafts[stageIndex] === undefined) return state;
      const conflictedLocalDrafts = { ...state.conflictedLocalDrafts };
      delete conflictedLocalDrafts[stageIndex];
      return {
        ...state,
        conflictedLocalDrafts,
        unresolvedSyncConflicts: markSyncConflict(state.unresolvedSyncConflicts, stageIndex, false),
        saveStatusByStage:
          status === "conflict"
            ? markSaveStatus(state.saveStatusByStage, stageIndex, "saved")
            : state.saveStatusByStage,
      };
    }
  }
}
