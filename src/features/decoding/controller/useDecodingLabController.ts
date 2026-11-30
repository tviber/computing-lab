import { createEffect, createMemo, createSignal, snapshot } from "solid-js";
import { createReducer } from "../../../shared/lab/createReducer";
import { statusForStage } from "../../../shared/lab/saveStatus.ts";
import { useAutosaveDraft } from "../../../shared/lab/useAutosaveDraft";
import { reconcileConflictedStage, useLabProject } from "../../../shared/lab/useLabProject";

import { runData } from "../domain/payload.ts";
import type {
  DecodingDraft,
  DecodingJudgeResult,
  DecodingSubmission,
  LabPayload,
} from "../domain/protocol.ts";
import { friendlyRunError } from "../domain/runErrors.ts";
import { sanitizePixels, sanitizeText } from "../domain/verify.ts";
import {
  createDecodingLessonState,
  draftOf,
  isStageUnlocked,
  stageOf,
  transitionDecodingLesson,
  type DecodingLessonAction,
} from "../lesson/state.ts";
import {
  BMP_HELPER,
  REPAIR_HELPER,
  runDecode,
  runDecodeWithStdout,
} from "../runtime/pyodideRunner.ts";
import { createDecodingViewModel } from "./createViewModel.ts";
import { useDecodeExecution } from "./useDecodeExecution.ts";
import type { DecodingLabActions, DecodingRunResult, DecodingWorkspaceProps } from "./viewModel.ts";

export type DecodingControllerOptions = {
  scopeId: string;
  ready: boolean;
  userId: string;
  stageLink?: unknown;
  staff?: boolean;
};

export function useDecodingLabController(
  options: DecodingControllerOptions | (() => DecodingControllerOptions),
): DecodingWorkspaceProps {
  const getOpts = typeof options === "function" ? options : () => options;

  const [state, dispatch] = createReducer(
    transitionDecodingLesson,
    createDecodingLessonState(1, getOpts().staff ?? false),
  );
  const [submitError, setSubmitError] = createSignal<string | null>(null);
  const stage = createMemo(() => stageOf(state()));
  const draft = createMemo(() => draftOf(state()));
  const payload = createMemo(() => state().payloads[state().stageIndex]);
  const inputRevision = createMemo(() => state().inputRevisions[state().stageIndex] ?? 0);
  const visiblePayload = createMemo(() => snapshot(payload()));
  const hiddenPayload = createMemo(() => snapshot(state().payloads[5]));

  let clearTransientRef: (() => void) | null = null;

  const project = useLabProject<
    DecodingDraft,
    { payloads: Record<number, LabPayload> },
    DecodingLessonAction
  >(() => {
    const opts = getOpts();
    return {
      scopeId: opts.scopeId,
      labId: "decoding",
      ready: opts.ready,
      stageIndex: state().stageIndex,
      onResetSuccess: () => clearTransientRef?.(),
      toAction: (proj, meta) => ({
        type: "load-project",
        currentStage: proj.currentStage,
        passedStages: proj.passedStages,
        draftRevisions: proj.draftRevisions,
        drafts: Object.fromEntries(
          Object.entries(proj.drafts ?? {}).map(([key, value]) => [Number(key), value]),
        ),
        payloads: proj.payloads ?? {},
        freeNavigation: proj.staffFreeNavigation ?? getOpts().staff ?? false,
        isReset: meta?.isReset,
      }),
      dispatch,
    };
  });

  const reconcileConflict = (s: number) =>
    reconcileConflictedStage({
      fetchProject: project.fetchProject,
      stageIndex: s,
      onResolved: (stageIndex, proj) =>
        dispatch({
          type: "resolve-save-conflict",
          stageIndex,
          draft: proj.drafts?.[stageIndex],
          revision: proj.draftRevisions?.[stageIndex],
        }),
      onSyncError: (stageIndex) => dispatch({ type: "mark-save-sync-error", stageIndex }),
    });

  useAutosaveDraft<DecodingDraft>(() => {
    const currentState = state();
    return {
      flushPreservedDrafts: project.flushPreservedDrafts,
      saveStatuses: project.projectLoaded ? currentState.saveStatusByStage : undefined,
      scopeId: getOpts().scopeId,
      labId: "decoding",
      saveStatus:
        project.projectLoaded && !project.resetting
          ? statusForStage(currentState.saveStatusByStage, currentState.stageIndex)
          : "idle",
      stageIndex: currentState.stageIndex,
      draftOf: (index) => draftOf(state(), index),
      deps: [currentState.drafts],
      expectedGeneration: project.projectGeneration,
      resetVersion: project.saveGeneration,
      expectedRevisionOf: (s) => state().draftRevisions[s] ?? 0,
      onSaving: (s) => dispatch({ type: "mark-saving", stageIndex: s }),
      onSaved: (s, revision) => dispatch({ type: "mark-saved", stageIndex: s, revision }),
      onError: (s) => dispatch({ type: "mark-save-error", stageIndex: s }),
      onConflict: (s) => reconcileConflict(s),
    };
  });

  const decodeExec = useDecodeExecution<DecodingRunResult>(() => ({
    stageIndex: state().stageIndex,
    inputRevision: inputRevision(),
    describeError: (error) =>
      friendlyRunError(error instanceof Error ? error.message : String(error)),
  }));
  const clearTransientRuns = () => {
    decodeExec.clear();
    project.invalidateJudge();
    setSubmitError(null);
  };
  clearTransientRef = () => clearTransientRuns();

  const executionContext = createMemo(() => {
    const opts = getOpts();
    return `${opts.scopeId}\0${opts.userId}\0${opts.ready ? 1 : 0}\0${state().stageIndex}`;
  });
  let lastExecutionContext: string | undefined;
  createEffect(executionContext, (context) => {
    if (context === lastExecutionContext) return;
    lastExecutionContext = context;
    clearTransientRuns();
  });

  let stageLinkApplied = false;
  createEffect(
    () => project.projectLoaded,
    (loaded) => {
      if (stageLinkApplied || !loaded) return;
      stageLinkApplied = true;
      const wanted = Number(getOpts().stageLink);
      if (Number.isInteger(wanted) && isStageUnlocked(state(), wanted)) {
        dispatch({ type: "select-stage", stageIndex: wanted });
      }
    },
  );

  const model = createMemo(() =>
    createDecodingViewModel({
      state: {
        ...state(),
        payloads: { 5: hiddenPayload()!, [state().stageIndex]: visiblePayload()! },
      },
      userId: getOpts().userId,
      running: decodeExec.running,
      lastRun: decodeExec.result,
      runError: decodeExec.error,
      submitting: project.submittingJudge || project.resetting,
      loadError: project.loadError ?? null,
      submitError: submitError(),
    }),
  );

  const run = () => {
    const currentPayload = payload();
    const currentEditor = model().editor;
    if (!currentPayload || !currentEditor) return;
    const { source } = currentEditor;
    void decodeExec.execute(async () => {
      if (currentPayload.kind === "repair") {
        // One worker, one request: all samples use the same decoder definition.
        // Python returns even incorrect but well-formed matrices for visual diagnosis.
        const { result, stdout } = await runDecodeWithStdout(
          source,
          currentPayload.samples.map((sample) => [...sample.bytes]),
          {
            preamble: REPAIR_HELPER,
            call: "[decode(sample) for sample in data]",
          },
        );
        if (!Array.isArray(result) || result.length !== currentPayload.samples.length) {
          throw new Error("decode 要为三份文件各返回一张像素矩阵。");
        }
        const images = result.map(sanitizePixels);
        if (!images.every((image): image is NonNullable<typeof image> => image !== null)) {
          throw new Error("猫图还没成形：每张图应返回二维列表，像素写成 [R, G, B]。");
        }
        return { images, stdout };
      }
      // Project state is backed by Solid stores. Re-materialize worker input as
      // plain structured-cloneable data before crossing the worker boundary.
      const workerData = JSON.parse(JSON.stringify(runData(currentPayload))) as unknown;
      const result = await runDecode(source, workerData, { preamble: BMP_HELPER });
      const text = sanitizeText(result);
      if (!text) throw new Error("密文还没提取出来：decode 要返回一段 1～200 字符的文字。");
      return { text } as DecodingRunResult;
    });
  };

  const onSubmit = async () => {
    const scopeId = getOpts().scopeId;
    const currentStage = stage();
    const currentPayload = payload();
    const currentModel = model();
    const currentDraft = draft();
    if (!scopeId || !currentStage || !currentPayload) return;
    const blocker = currentModel.submission.blocker;
    if (blocker) {
      dispatch({ type: "message", text: blocker });
      return;
    }
    const submittedStage = currentStage.index;
    const submittedRevision = inputRevision();
    setSubmitError(null);
    const lastRun = currentModel.output?.lastRun;
    const artifact =
      currentStage.kind === "files"
        ? { verdicts: currentDraft.verdicts }
        : currentStage.kind === "repair"
          ? { images: lastRun && "images" in lastRun ? lastRun.images : [] }
          : currentStage.kind === "bmp"
            ? { pixels: lastRun && "pixels" in lastRun ? lastRun.pixels : [] }
            : { text: lastRun && "text" in lastRun ? lastRun.text : "" };
    const submission: DecodingSubmission = {
      stageIndex: currentStage.index,
      artifact,
      code: currentModel.editor?.source,
      controls: currentModel.controls,
    };
    const response = await project.postJudge<DecodingJudgeResult>(submission, {
      isStillCurrent: () =>
        state().stageIndex === submittedStage && inputRevision() === submittedRevision,
    });
    if (response.status === "applied") {
      const outcome = response.outcome;
      dispatch({ type: "judge-result", outcome });
      if (!outcome.passed) {
        dispatch({
          type: "message",
          text:
            outcome.parts.find((part) => !part.ok)?.detail ?? "证据还没对齐，调整读法后再试一次。",
        });
      }
    } else if (response.status === "error") {
      setSubmitError(response.error);
    }
  };

  const actions: DecodingLabActions = {
    selectStage: (stageIndex) => {
      dispatch({ type: "select-stage", stageIndex });
    },
    dismissMessage: () => dispatch({ type: "dismiss-message" }),
    setCode: (code) => dispatch({ type: "set-code", code }),
    setControls: (patch) => dispatch({ type: "set-controls", patch }),
    run,
    setVerdict: (fileIndex, verdict, expectDecoder) =>
      dispatch({
        type: "set-verdict",
        fileIndex,
        stageIndex: state().stageIndex,
        verdict,
        expectDecoder,
      }),
    submit: onSubmit,
    restoreConflictLocal: () =>
      dispatch({ type: "restore-conflict-draft", stageIndex: state().stageIndex }),
    discardConflictLocal: () =>
      dispatch({ type: "discard-conflict-draft", stageIndex: state().stageIndex }),
    retrySyncConflict: () => reconcileConflict(state().stageIndex),
  };

  return {
    get model() {
      return model();
    },
    /** Getter, not a snapshot: attempts change as the student submits. */
    get attempts() {
      return project.attemptsOf(state().stageIndex);
    },
    /** Decoding stages carry a single hint, so the level is always 1. */
    onHintOpen: (level: number) => project.recordHint(state().stageIndex, level),
    actions,
    resetControls: project.resetControls,
  };
}
