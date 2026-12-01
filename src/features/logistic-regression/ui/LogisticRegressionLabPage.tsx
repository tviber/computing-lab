import { useSearchParams } from "@solidjs/router";
import { createMemo, createSignal, For, Show, untrack } from "solid-js";
import { useLabRuntime } from "../../../shared/lab/runtime";
import { createReducer } from "../../../shared/lab/createReducer";
import { LabSaveIndicator, useLabSession } from "../../../shared/lab/useLabSession";
import { LabPageShell } from "../../../shared/lab/LabPageShell";
import { labMetadata, labStageTitle } from "../../../shared/lab/labMetadata";
import { StageRail } from "../../../shared/lab/StageRail";
import { AppPageLayout } from "../../../shared/layout/AppTopbar";
import { DismissibleAlert } from "../../../shared/ui/DismissibleAlert";
import { HintDisclosure } from "../../../shared/ui/HintDisclosure";
import { MathText } from "../../../shared/ui/MathFormula";
import type {
  LogisticRegressionDraft,
  LogisticRegressionJudgeResult,
  LogisticRegressionProjectExtras,
} from "../domain/protocol.ts";
import {
  getLogisticRegressionStage,
  LOGISTIC_REGRESSION_STAGES,
  logisticRegressionStageUnlocked,
} from "../domain/stages.ts";
import {
  createLogisticRegressionLessonState,
  draftOf,
  isStageUnlocked,
  stageOf,
  summaryForStage,
  transitionLogisticRegressionLesson,
  type LogisticRegressionLessonAction,
  type LogisticRegressionLessonState,
} from "../lesson/state.ts";
import { LogisticWorkspace } from "./LogisticWorkspace.tsx";
import { useLogisticStageData } from "./useLogisticStageData.tsx";
import "./logisticRegression.css";
import "./lrStageLayout.css";

const DOCK_WIDTH_KEY = "computing-lab:logistic-dock-width";
const DOCK_MIN = 320;
const DOCK_MAX = 560;

function parseRequestedStage(raw: unknown): number | null {
  const rawValue = (raw as { stage?: unknown } | null)?.stage;
  const rawStage = Array.isArray(rawValue) ? rawValue[0] : rawValue;
  const parsedStage =
    typeof rawStage === "number" || (typeof rawStage === "string" && rawStage.trim() !== "")
      ? Number(rawStage)
      : NaN;
  return Number.isInteger(parsedStage) &&
    LOGISTIC_REGRESSION_STAGES.some((candidate) => candidate.index === parsedStage)
    ? parsedStage
    : null;
}

function readDockWidth(): number {
  try {
    const raw = Number(globalThis.localStorage?.getItem(DOCK_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= DOCK_MIN && raw <= DOCK_MAX) return raw;
  } catch {
    /* storage unavailable: fall back to the default */
  }
  return 400;
}

/**
 * Widest the dock may get before the stage column drops below its own floor.
 *
 * `lrStageLayout.css` enforces that floor in the grid, so this is not what keeps
 * the phone readable — it keeps the *stored* width equal to the *rendered* one,
 * so the drag handle never detaches from the dock edge and a drag that hits the
 * limit simply stops instead of being silently overridden by the grid.
 *
 * The floor and the gap are read back from the stylesheet so the two cannot
 * drift apart.
 */
function dockWidthLimit(resizer: Element | null): number {
  const workspace = resizer?.closest(".lr-workspace");
  if (!(workspace instanceof HTMLElement)) return DOCK_MAX;
  const style = getComputedStyle(workspace);
  const stageMin = Number.parseFloat(style.getPropertyValue("--lr-stage-min")) || 0;
  const gap = Number.parseFloat(style.columnGap) || 0;
  return Math.max(DOCK_MIN, workspace.getBoundingClientRect().width - stageMin - gap);
}

export function LogisticRegressionLabPage() {
  const [searchParams] = useSearchParams();
  const runtime = useLabRuntime();
  const [state, dispatch] = createReducer(
    transitionLogisticRegressionLesson,
    createLogisticRegressionLessonState(untrack(() => parseRequestedStage(searchParams))),
  );
  const [submitError, setSubmitError] = createSignal<string | null>(null);
  const [judgedStage, setJudgedStage] = createSignal<number | null>(null);
  const [dismissedIntros, setDismissedIntros] = createSignal<ReadonlySet<number>>(new Set());
  const [dockCollapsed, setDockCollapsed] = createSignal(false);
  const [dockWidth, setDockWidth] = createSignal(readDockWidth());

  let dragStart: { x: number; width: number } | null = null;
  const onResizeDown = (event: PointerEvent & { currentTarget: HTMLElement }) => {
    dragStart = { x: event.clientX, width: dockWidth() };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onResizeMove = (event: PointerEvent & { currentTarget: HTMLElement }) => {
    if (!dragStart) return;
    const next = dragStart.width - (event.clientX - dragStart.x);
    const limit = dockWidthLimit(event.currentTarget);
    setDockWidth(Math.max(DOCK_MIN, Math.min(DOCK_MAX, limit, Math.round(next))));
  };
  const onResizeUp = () => {
    if (!dragStart) return;
    dragStart = null;
    try {
      globalThis.localStorage?.setItem(DOCK_WIDTH_KEY, String(dockWidth()));
    } catch {
      /* storage unavailable: keep the width for this session only */
    }
  };

  const stage = createMemo(() => stageOf(state()));
  const stageData = useLogisticStageData(state, stage);
  const railStages = createMemo(() =>
    LOGISTIC_REGRESSION_STAGES.map((item) => {
      if (!item.optional || isStageUnlocked(state(), item.index)) return item;
      return {
        ...item,
        title: `Bonus ${item.index - 4} · 待解锁`,
        englishTitle: item.index === 5 ? "完成主线后揭晓" : "完成上一关 Bonus 后揭晓",
      };
    }),
  );

  const session = useLabSession<
    LogisticRegressionDraft,
    LogisticRegressionProjectExtras,
    LogisticRegressionLessonAction,
    LogisticRegressionLessonState
  >(() => ({
    scopeId: () => runtime.scopeId,
    ready: () => runtime.ready,
    labId: "logistic-regression",
    state,
    dispatch,
    dispatchSession: dispatch,
    draftOf: (stageIndex) => draftOf(state(), stageIndex),
    onResetSuccess: () => {
      setSubmitError(null);
      setJudgedStage(null);
    },
    toAction: (loaded, meta) => ({
      type: "load-project",
      currentStage: loaded.currentStage,
      passedStages: loaded.passedStages,
      draftRevisions: loaded.draftRevisions,
      drafts: Object.fromEntries(
        Object.entries(loaded.drafts ?? {}).map(([key, value]) => [Number(key), value]),
      ),
      runSummaries: loaded.runSummaries,
      trainedSettings: loaded.trainedSettings,
      isReset: meta?.isReset,
    }),
  }));
  const { project } = session;

  const submitJudge = async (stageIndex: number, draft: LogisticRegressionDraft) => {
    if (!runtime.scopeId || !logisticRegressionStageUnlocked(state().passedStages, stageIndex)) {
      return;
    }
    setSubmitError(null);
    const response = await project.postJudge<LogisticRegressionJudgeResult>({ stageIndex, draft });
    if (response.status === "applied") {
      setJudgedStage(stageIndex);
      dispatch({ type: "judge-result", stageIndex, outcome: response.outcome });
    } else if (response.status === "error") {
      setSubmitError(response.error);
    }
  };

  const submitting = () => project.submittingJudge || project.resetting;
  const { activeIndex, activeKind } = stageData;
  const activePassed = createMemo(() => state().passedStages.includes(activeIndex()));
  const activeResult = createMemo(() => summaryForStage(state(), activeIndex(), judgedStage()));
  const hasNextStage = () => {
    const latestStage = LOGISTIC_REGRESSION_STAGES[LOGISTIC_REGRESSION_STAGES.length - 1];
    return latestStage !== undefined && activeIndex() < latestStage.index;
  };

  const selectStage = (stageIndex: number) => {
    setSubmitError(null);
    dispatch({ type: "select-stage", stageIndex });
  };
  const goNextStage = () => {
    if (hasNextStage() && getLogisticRegressionStage(activeIndex() + 1)) {
      selectStage(activeIndex() + 1);
    }
  };
  const updateDraft = (stageIndex: number, draft: LogisticRegressionDraft) =>
    dispatch({ type: "update-draft", stageIndex, draft });

  const introOpen = () => {
    const current = stage();
    return current !== undefined && !dismissedIntros().has(current.index);
  };
  const closeIntro = () => {
    const current = stage();
    if (!current) return;
    setDismissedIntros((prev) => new Set(prev).add(current.index));
  };
  const reopenIntro = () => {
    const current = stage();
    if (!current) return;
    setDismissedIntros((prev) => {
      const next = new Set(prev);
      next.delete(current.index);
      return next;
    });
  };

  const activeError = () => project.loadError ?? submitError();
  const currentStageLabel = () => {
    const current = stage();
    if (!current) return undefined;
    return current.optional ? `选做 ${current.index - 4} / 3` : `第 ${current.index} 关`;
  };

  const errorBanner = (
    <>
      <Show when={state().message}>
        {(message) => (
          <DismissibleAlert onDismiss={() => dispatch({ type: "dismiss-message" })}>
            {message()}
          </DismissibleAlert>
        )}
      </Show>
      <Show when={activeError()}>
        {(error) => (
          <p class="test-error" role="alert">
            {error()}
          </p>
        )}
      </Show>
    </>
  );

  /**
   * Progressive disclosure, same rule as `StageBrief`: the first hint is always
   * readable, every further hint waits for one more failed submission. Reporting
   * opens through `onOpenChange` is what feeds the teacher dashboard's
   * help-seeking counts.
   *
   * After the stage is passed the hints stay readable for review but are no
   * longer recorded: reading them back is not help-seeking, and counting it
   * would turn a "掌握" into a "勉强通过" after the fact.
   */
  const visibleHints = () => {
    const all = stage()?.hints ?? [];
    if (activePassed()) return all;
    const unlocked = Math.min(all.length, 1 + Math.max(0, project.attemptsOf(activeIndex())));
    return all.slice(0, unlocked);
  };
  const lockedHints = () =>
    activePassed() ? 0 : Math.max(0, (stage()?.hints?.length ?? 0) - visibleHints().length);

  const hints = () => (
    <div class="lr-hint-stack">
      <For each={visibleHints()}>
        {(hint, index) => (
          <HintDisclosure
            onOpenChange={(open) => {
              if (open && !activePassed()) project.recordHint(activeIndex(), index() + 1);
            }}
          >
            <ul class="lr-hint-list">
              <li>
                <MathText>{hint}</MathText>
              </li>
            </ul>
          </HintDisclosure>
        )}
      </For>
      <Show when={lockedHints() > 0}>
        <p class="lr-panel-note">还有 {lockedHints()} 条提示，提交判定后逐条解锁。</p>
      </Show>
    </div>
  );

  return (
    <AppPageLayout
      class="lr-lab lab-shell-fill"
      topbar={<LabSaveIndicator controls={session.saveIndicator} />}
      topbarProps={{ title: labStageTitle("logistic-regression", stage()?.title) }}
    >
      <LabPageShell
        collapsedLabel={currentStageLabel()}
        labId="logistic-regression"
        rail={
          <StageRail
            label={labMetadata["logistic-regression"].title}
            onSelect={selectStage}
            passedStages={state().passedStages}
            stageIndex={state().stageIndex}
            stages={railStages()}
            unlocked={(item) => isStageUnlocked(state(), item.index)}
          />
        }
        resetControls={project.resetControls}
      >
        <Show when={stage()}>
          {(currentStage) => (
            <LogisticWorkspace
              activeIndex={activeIndex()}
              activeKind={activeKind()}
              activePassed={activePassed()}
              activeResult={activeResult()}
              bonusModel={stageData.trainedModel()}
              dockCollapsed={dockCollapsed()}
              dockWidth={dockWidth()}
              errorBanner={errorBanner}
              hasNextStage={hasNextStage()}
              hints={hints()}
              introOpen={introOpen()}
              phoneCaption={stageData.phoneCaption()}
              phoneMode={stageData.phoneMode()}
              phoneSms={stageData.phoneSms()}
              projectLoaded={project.projectLoaded}
              redTeamTraining={stageData.redTeamTraining()}
              saveGeneration={project.saveGeneration}
              stage={currentStage()}
              stageFooter={stageData.stageFooter()}
              state={state()}
              submitting={submitting()}
              onCloseIntro={closeIntro}
              onNextStage={goNextStage}
              onReopenIntro={reopenIntro}
              onResizeDown={onResizeDown}
              onResizeMove={onResizeMove}
              onResizeUp={onResizeUp}
              onSelectMessage={(id) =>
                updateDraft(2, {
                  ...draftOf(state(), 2),
                  selectedMsgId: id,
                })
              }
              onSetDockCollapsed={setDockCollapsed}
              onSubmit={submitJudge}
              onUpdateDraft={updateDraft}
            />
          )}
        </Show>
      </LabPageShell>
    </AppPageLayout>
  );
}
