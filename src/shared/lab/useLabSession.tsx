import {
  reconcileConflictedStage,
  useLabProject,
  type UseLabProjectOptions,
} from "./useLabProject";
import { useAutosaveDraft } from "./useAutosaveDraft";
import { SaveIndicator } from "./SaveIndicator";
import {
  statusForStage,
  syncConflictForStage,
  type SaveStatusByStage,
  type SyncConflictByStage,
} from "./saveStatus";
import type { LabProjectPayload } from "./contracts";

export type LabSessionState<TDraft> = {
  stageIndex: number;
  drafts: Record<number, TDraft>;
  draftRevisions: Record<number, number>;
  saveStatusByStage: SaveStatusByStage;
  unresolvedSyncConflicts: SyncConflictByStage;
  conflictedLocalDrafts: Partial<Record<number, TDraft>>;
};

export type LabSessionAction<TDraft> =
  | { type: "mark-saving"; stageIndex: number }
  | {
      type: "mark-saved";
      stageIndex: number;
      revision?: number;
      componentsRevision?: number;
      componentsSeq?: number;
    }
  | { type: "mark-save-error"; stageIndex: number }
  | { type: "mark-save-sync-error"; stageIndex: number }
  | {
      type: "resolve-save-conflict";
      stageIndex: number;
      draft?: TDraft;
      revision?: number;
    }
  | { type: "restore-conflict-draft"; stageIndex: number }
  | { type: "discard-conflict-draft"; stageIndex: number };

export type LabSessionAutosaveOptions<TDraft, TState extends LabSessionState<TDraft>> = {

  ready?: (project: { projectLoaded: boolean; loadError: string | null }) => boolean;
  bodyFor?: (stageIndex: number, draft: TDraft) => Record<string, unknown>;
  holdSend?: (stageIndex: number, draft: TDraft) => boolean;
  deps?: (state: TState) => unknown[];
  expectedComponentsRevisionOf?: (state: TState) => number;
  componentsSeqOf?: (state: TState) => number;
};

export type LabSessionOptions<TDraft, TExtras, TAction, TState extends LabSessionState<TDraft>> = {
  scopeId: () => string | undefined;
  ready: () => boolean;
  labId: string;
  state: () => TState;
  dispatch: (action: TAction) => void;
  dispatchSession: (action: LabSessionAction<TDraft>) => void;
  draftOf: (stageIndex: number) => TDraft | undefined;
  toAction: UseLabProjectOptions<TDraft, TExtras, TAction>["toAction"];
  onResetSuccess?: () => void;
  stageAffectedByReset?: UseLabProjectOptions<TDraft, TExtras, TAction>["stageAffectedByReset"];

  hasConflictBackup?: (state: TState) => boolean;
  autosave?: LabSessionAutosaveOptions<TDraft, TState>;
  actions?: {

    saved?: (
      stageIndex: number,
      revision?: number,
      componentsRevision?: number,
      componentsSeq?: number,
    ) => TAction;

    resolvedConflict?: (
      stageIndex: number,
      project: LabProjectPayload<TDraft> & TExtras,
    ) => TAction;
  };
};

export type LabSaveIndicatorControls = {
  status: () => ReturnType<typeof statusForStage>;
  unresolvedSyncConflict: () => boolean;
  onRetrySync: () => void;
  onRestoreLocal: () => (() => void) | undefined;
  onDiscardLocal: () => (() => void) | undefined;
};

export function LabSaveIndicator(props: { controls: LabSaveIndicatorControls }) {
  return (
    <SaveIndicator
      onDiscardLocal={props.controls.onDiscardLocal()}
      onRestoreLocal={props.controls.onRestoreLocal()}
      onRetrySync={props.controls.onRetrySync}
      status={props.controls.status()}
      unresolvedSyncConflict={props.controls.unresolvedSyncConflict()}
    />
  );
}

export function useLabSession<TDraft, TExtras, TAction, TState extends LabSessionState<TDraft>>(
  getOptions: () => LabSessionOptions<TDraft, TExtras, TAction, TState>,
) {
  const latestOptions = () => getOptions();

  const project = useLabProject<TDraft, TExtras, TAction>(() => {
    const options = latestOptions();
    return {
      scopeId: options.scopeId(),
      labId: options.labId,
      ready: options.ready(),
      stageIndex: options.state().stageIndex,
      stageAffectedByReset: options.stageAffectedByReset,
      onResetSuccess: options.onResetSuccess,
      toAction: options.toAction,
      dispatch: options.dispatch,
    };
  });

  const reconcileConflict = (stageIndex: number) => {
    const options = latestOptions();
    reconcileConflictedStage<TDraft, TExtras>({
      fetchProject: project.fetchProject,
      stageIndex,
      onResolved: (resolvedStage, loaded) => {
        const resolvedAction = options.actions?.resolvedConflict?.(resolvedStage, loaded);
        if (resolvedAction) {
          options.dispatch(resolvedAction);
        } else {
          options.dispatchSession({
            type: "resolve-save-conflict",
            stageIndex: resolvedStage,
            draft: loaded.drafts?.[resolvedStage],
            revision: loaded.draftRevisions?.[resolvedStage],
          });
        }
      },
      onSyncError: (failedStage) =>
        options.dispatchSession({ type: "mark-save-sync-error", stageIndex: failedStage }),
    });
  };

  useAutosaveDraft<TDraft>(() => {
    const options = latestOptions();
    const currentState = options.state();
    const autosave = options.autosave;
    const ready = autosave?.ready
      ? autosave.ready({
          projectLoaded: project.projectLoaded,
          loadError: project.loadError,
        })
      : project.projectLoaded;
    return {
      flushPreservedDrafts: project.flushPreservedDrafts,
      saveStatuses: ready ? currentState.saveStatusByStage : undefined,
      scopeId: options.scopeId(),
      labId: options.labId,
      saveStatus:
        ready && !project.resetting
          ? statusForStage(currentState.saveStatusByStage, currentState.stageIndex)
          : "idle",
      stageIndex: currentState.stageIndex,
      draftOf: options.draftOf,
      deps: autosave?.deps?.(currentState) ?? [currentState.drafts],
      expectedGeneration: project.projectGeneration,
      resetVersion: project.saveGeneration,
      expectedRevisionOf: (stageIndex) => options.state().draftRevisions[stageIndex] ?? 0,
      bodyFor: autosave?.bodyFor,
      holdSend: autosave?.holdSend,
      expectedComponentsRevisionOf: autosave?.expectedComponentsRevisionOf
        ? () => autosave.expectedComponentsRevisionOf?.(options.state()) ?? 0
        : undefined,
      componentsSeqOf: autosave?.componentsSeqOf
        ? () => autosave.componentsSeqOf?.(options.state()) ?? 0
        : undefined,
      onSaving: (stageIndex) => options.dispatchSession({ type: "mark-saving", stageIndex }),
      onSaved: (stageIndex, revision, componentsRevision, componentsSeq) => {
        const savedAction = options.actions?.saved?.(
          stageIndex,
          revision,
          componentsRevision,
          componentsSeq,
        );
        if (savedAction) {
          options.dispatch(savedAction);
        } else {
          options.dispatchSession({ type: "mark-saved", stageIndex, revision });
        }
      },
      onError: (stageIndex) => options.dispatchSession({ type: "mark-save-error", stageIndex }),
      onConflict: reconcileConflict,
    };
  });

  const saveIndicator: LabSaveIndicatorControls = {
    status: () => {
      const current = latestOptions().state();
      return statusForStage(current.saveStatusByStage, current.stageIndex);
    },
    unresolvedSyncConflict: () => {
      const current = latestOptions().state();
      return syncConflictForStage(current.unresolvedSyncConflicts, current.stageIndex);
    },
    onRetrySync: () => reconcileConflict(latestOptions().state().stageIndex),
    onRestoreLocal: () => {
      const options = latestOptions();
      const current = options.state();
      const hasBackup =
        options.hasConflictBackup?.(current) ??
        current.conflictedLocalDrafts[current.stageIndex] !== undefined;
      if (!hasBackup) return undefined;
      return () =>
        options.dispatchSession({
          type: "restore-conflict-draft",
          stageIndex: latestOptions().state().stageIndex,
        });
    },
    onDiscardLocal: () => {
      const options = latestOptions();
      const current = options.state();
      const hasBackup =
        options.hasConflictBackup?.(current) ??
        current.conflictedLocalDrafts[current.stageIndex] !== undefined;
      if (!hasBackup) return undefined;
      return () =>
        options.dispatchSession({
          type: "discard-conflict-draft",
          stageIndex: latestOptions().state().stageIndex,
        });
    },
  };

  return {
    project,
    reconcileConflict,
    saveIndicator,
  };
}
