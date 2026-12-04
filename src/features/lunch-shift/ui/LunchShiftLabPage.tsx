import { Button } from "@ui-sdk/solid/button";
import {
  createEffect,
  createMemo,
  createSignal,
  lazy,
  Loading,
  onCleanup,
  Show,
  untrack,
} from "solid-js";
import { labMetadata, labStageTitle } from "../../../shared/lab/labMetadata";
import { createReducer } from "../../../shared/lab/createReducer";
import { LabPageShell } from "../../../shared/lab/LabPageShell";
import { useLabRuntime } from "../../../shared/lab/runtime";
import { StageLink, StageRail } from "../../../shared/lab/StageRail";
import { LabSaveIndicator, useLabSession } from "../../../shared/lab/useLabSession";
import { AppPageLayout } from "../../../shared/layout/AppTopbar";
import { Hint } from "../../../shared/ui/Hint";
import { Icon } from "../../../shared/ui/Icon";
import { MobileActionBar } from "../../../shared/ui/MobileActionBar";
import type {
  DeliveryDraft,
  PrepDraft,
  FullAutoDraft,
  StoveDraft,
  LunchDraft,
  LunchJudgeResult,
  LunchProjectExtras,
  LunchProjectPayload,
  ManualShiftDraft,
  QueueDraft,
} from "../domain/protocol.ts";
import type { RushReport } from "../domain/rushGame.ts";
import { finalRushSeeds, practiceRushSeeds } from "../domain/rushScenario.ts";
import { baselineStoveTable, STOVE_STARTER_CODE } from "../domain/stove.ts";
import { LUNCH_STAGES, lunchStageAffectedByReset } from "../domain/stages.ts";
import { challengeUnlocked } from "../domain/waveGenerator.ts";
import {
  createLunchLessonState,
  draftOf,
  isStageUnlocked,
  stageOf,
  transitionLunchLesson,
  type LunchLessonAction,
  type LunchLessonState,
} from "../lesson/state.ts";
import { LunchStageDock } from "./LunchStageDock.tsx";
import { warmPyodide } from "../runtime/pyodideRunner.ts";
import { PRIORITY_STARTER_CODE } from "../domain/priority.ts";
import { RushGame, type RushStageAutomation } from "./RushGame.tsx";
import { PressureChallenge } from "./PressureChallenge.tsx";
import type { DeliveryMode } from "./ProductionRuleDock.tsx";
import "./lunchShift.css";
import "./lunchStageLayout.css";
import "./pressureChallenge.css";

const DeliveryStageScene = lazy(() => import("./DeliveryStageScene.tsx"), {
  export: "DeliveryStageScene",
});
const PrepStageScene = lazy(() => import("./PrepStageScene.tsx"), { export: "PrepStageScene" });

type MobilePanel = "stage" | "rules";

export function LunchShiftLabPage() {
  const runtime = useLabRuntime();
  const isStaff = () => runtime.freeNavigation;
  const [state, dispatch] = createReducer(
    transitionLunchLesson,
    createLunchLessonState(
      1,
      untrack(() => isStaff()),
    ),
  );
  const [submitError, setSubmitError] = createSignal<string | null>(null);
  const [judgedStage, setJudgedStage] = createSignal<number | null>(null);
  const [dockCollapsed, setDockCollapsed] = createSignal(false);
  const [manualReport, setManualReport] = createSignal<RushReport | null>(null);
  const [dockHighlight, setDockHighlight] = createSignal(false);
  const [mobilePanel, setMobilePanel] = createSignal<MobilePanel>("stage");
  const [challengeOpen, setChallengeOpen] = createSignal(false);
  const [deliveryMode, setDeliveryMode] = createSignal<DeliveryMode>("single");
  let dockHighlightTimer: number | undefined;
  onCleanup(() => window.clearTimeout(dockHighlightTimer));

  const stage = createMemo(() => stageOf(state()));
  const stageIndex = () => stage()?.index ?? 1;

  const session = useLabSession<
    LunchDraft,
    LunchProjectExtras,
    LunchLessonAction,
    LunchLessonState
  >(() => ({
    scopeId: () => runtime.scopeId,
    ready: () => runtime.ready,
    labId: "lunch-shift",
    state,
    dispatch,
    dispatchSession: dispatch,
    draftOf: (index) => draftOf(state(), index),
    stageAffectedByReset: lunchStageAffectedByReset,
    onResetSuccess: () => {
      setSubmitError(null);
      setJudgedStage(null);
      setManualReport(null);
      setDeliveryMode("single");
    },
    toAction: (project: LunchProjectPayload, meta) => ({
      type: "load-project",
      currentStage: project.currentStage,
      passedStages: project.passedStages,
      draftRevisions: project.draftRevisions,
      drafts: Object.fromEntries(
        Object.entries(project.drafts ?? {}).map(([key, value]) => [Number(key), value]),
      ),
      runSummaries: project.runSummaries,
      aiOrders: project.aiOrders,
      freeNavigation: project.staffFreeNavigation ?? isStaff(),
      isReset: meta?.isReset,
    }),
  }));
  const { project } = session;

  createEffect(
    () => project.projectLoaded,
    (loaded) => {
      if (loaded) warmPyodide();
    },
  );

  let initializedStage = false;
  createEffect(
    () => state().stageIndex,
    () => {
      if (!initializedStage) {
        initializedStage = true;
        return;
      }
      setManualReport(null);
      setSubmitError(null);
      setMobilePanel("stage");
      setDeliveryMode("single");
    },
  );

  const submitJudge = async (index: number, draft: LunchDraft) => {
    if (!runtime.scopeId) return;
    setSubmitError(null);
    const response = await project.postJudge<LunchJudgeResult>({ stageIndex: index, draft });
    if (response.status === "applied") {
      setJudgedStage(index);
      dispatch({ type: "judge-result", outcome: response.outcome });
    } else if (response.status === "error") {
      setSubmitError(response.error);
    }
  };
  const submitting = () => project.submittingJudge || project.resetting;

  const passedStages = () => state().passedStages;
  const outcomeForStage = (index: number) =>
    judgedStage() === index ? state().judgeOutcome : null;
  const summaryFor = (index: number, key: keyof LunchProjectExtras["runSummaries"]) =>
    outcomeForStage(index)?.testSummary ?? state().runSummaries[key];

  const manualDraft = () => draftOf(state(), 1) as ManualShiftDraft;
  const intakeDraft = () => draftOf(state(), 2) as StoveDraft;
  const queueDraft = () => draftOf(state(), 3) as QueueDraft;
  const finalDraft = () => draftOf(state(), 4) as FullAutoDraft;
  const deliveryDraft = () => draftOf(state(), 5) as DeliveryDraft;
  const prepDraft = () => draftOf(state(), 6) as PrepDraft;

  const untouched = (code: string, starter: string) =>
    !code.trim() || code.trim() === starter.trim();
  const assignmentReady = (code: string, table: StoveDraft["assignment"]) =>
    table !== null || untouched(code, STOVE_STARTER_CODE);
  const priorityReady = (code: string, table: QueueDraft["priority"]) =>
    table !== null || untouched(code, PRIORITY_STARTER_CODE);
  const finalOrders = () => state().aiOrders ?? [];
  const stageSeeds = () =>
    stageIndex() === 4
      ? finalRushSeeds(finalOrders())
      : stageIndex() >= 2
        ? practiceRushSeeds()
        : undefined;
  const stageAutomation = (): RushStageAutomation => {
    if (stageIndex() === 1)
      return { intake: "auto", kitchen: "manual", delivery: "manual", priority: null };
    const final = stageIndex() === 4;
    return {
      intake: "auto",
      kitchen: "priority",
      delivery: final ? "auto" : "manual",
      assignment:
        (final ? finalDraft().assignment : intakeDraft().assignment) ?? baselineStoveTable(),
      priority: final ? finalDraft().priority : stageIndex() === 3 ? queueDraft().priority : null,
    };
  };
  const stageReady = () => {
    if (stageIndex() === 1) return true;
    if (stageIndex() === 4)
      return (
        assignmentReady(finalDraft().assignCode, finalDraft().assignment) &&
        priorityReady(finalDraft().queueCode, finalDraft().priority)
      );
    return (
      assignmentReady(intakeDraft().code, intakeDraft().assignment) &&
      (stageIndex() !== 3 || priorityReady(queueDraft().code, queueDraft().priority))
    );
  };
  const waitingNote = () => "代码改过了，先跑一遍规则，再开门。";
  const selectMobilePanel = (panel: MobilePanel) => {
    if (panel === "rules") setDockCollapsed(false);
    setMobilePanel(panel);
    if (window.matchMedia?.("(max-width: 767px)").matches) {
      window.requestAnimationFrame(() => {
        document.querySelector<HTMLElement>(".page-layout-content")?.scrollTo({ top: 0 });
      });
    }
  };
  const focusRules = () => {
    selectMobilePanel("rules");
    setDockHighlight(true);
    window.clearTimeout(dockHighlightTimer);
    dockHighlightTimer = window.setTimeout(() => setDockHighlight(false), 2200);
    window.requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(".lunch-stage-dock-scroll")
        ?.scrollTo({ top: 0, behavior: "smooth" });
      document.querySelector<HTMLElement>(".lunch-dock")?.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
    });
  };
  const submitCurrentStage = () => {
    if (stageIndex() === 1) return void submitJudge(1, manualDraft());
    if (stageIndex() === 2) return void submitJudge(2, intakeDraft());
    if (stageIndex() === 3) return void submitJudge(3, queueDraft());
    if (stageIndex() === 4) return void submitJudge(4, finalDraft());
    if (stageIndex() === 5) return void submitJudge(5, deliveryDraft());
    if (stageIndex() === 6) return void submitJudge(6, prepDraft());
  };
  const canSubmitCurrentStage = () => {
    if (submitting()) return false;
    if (stageIndex() === 1) return manualDraft().actions.length > 0 && Boolean(manualReport());
    if (stageIndex() === 2) return intakeDraft().assignment !== null;
    if (stageIndex() === 3) return queueDraft().priority !== null;
    if (stageIndex() === 4)
      return finalDraft().assignment !== null && finalDraft().priority !== null;
    if (stageIndex() === 5)
      return (
        deliveryDraft().delivery !== null &&
        (deliveryMode() === "single" || deliveryDraft().pair !== null)
      );
    return stageIndex() === 6 && prepDraft().prep !== null;
  };

  const onRunComplete = (actions: ManualShiftDraft["actions"], report: RushReport) => {
    if (stageIndex() === 1) {
      setManualReport(report);
      dispatch({ type: "update-manual", draft: { actions } });
    }
  };

  return (
    <AppPageLayout
      class={`lunch-lab lab-shell-fill mobile-panel-${mobilePanel()}${challengeOpen() ? " is-challenge-open" : ""}`}
      topbar={<LabSaveIndicator controls={session.saveIndicator} />}
      topbarProps={{ title: labStageTitle("lunch-shift", stage()?.title) }}
    >
      <LabPageShell
        collapsedLabel={stage() ? `第 ${stage()!.index} 关` : undefined}
        labId="lunch-shift"
        rail={
          <StageRail
            label={labMetadata["lunch-shift"].title}
            onSelect={(index) => dispatch({ type: "select-stage", stageIndex: index })}
            optionalActivities={
              challengeUnlocked(passedStages(), isStaff() || runtime.scopeId === "browser") ? (
                <li>
                  <StageLink
                    active={challengeOpen()}
                    onSelect={() => setChallengeOpen(true)}
                    optional
                    passed={false}
                    title="压力测试 · 无尽波次"
                    unlocked
                  />
                </li>
              ) : undefined
            }
            passedStages={passedStages()}
            stageIndex={state().stageIndex}
            stages={LUNCH_STAGES}
            unlocked={(item) => isStageUnlocked(state(), item.index)}
          />
        }
        resetControls={project.resetControls}
      >
        <Show keyed when={String(project.saveGeneration)}>
          {(_) => (
            <Show
              when={!challengeOpen()}
              fallback={
                <main class="lunch-challenge">
                  <PressureChallenge
                    assignment={finalDraft().assignment ?? intakeDraft().assignment}
                    assignCode={finalDraft().assignCode || intakeDraft().code}
                    priority={finalDraft().priority ?? queueDraft().priority}
                    priorityCode={finalDraft().queueCode || queueDraft().code}
                    onBack={() => setChallengeOpen(false)}
                  />
                </main>
              }
            >
              <main
                aria-label="设计餐馆系统实验区"
                class={`lunch-workspace${dockCollapsed() ? " is-stage-only" : ""} mobile-panel-${mobilePanel()}`}
              >
                <nav aria-label="运行画面和规则编辑切换" class="lunch-mobile-tabs">
                  <button
                    aria-controls="lunch-stage-panel"
                    aria-pressed={mobilePanel() === "stage" ? "true" : "false"}
                    onClick={() => selectMobilePanel("stage")}
                    type="button"
                  >
                    运行画面
                  </button>
                  <button
                    aria-controls="lunch-rules-panel"
                    aria-pressed={mobilePanel() === "rules" ? "true" : "false"}
                    onClick={() => selectMobilePanel("rules")}
                    type="button"
                  >
                    规则编辑
                  </button>
                </nav>
                <section
                  aria-label="餐馆舞台"
                  class={`lunch-stage-shell${stageIndex() >= 5 ? " is-production" : ""}`}
                  id="lunch-stage-panel"
                >
                  <Show when={stageIndex() <= 4}>
                    <RushGame
                      automation={stageAutomation()}
                      onNextStage={() =>
                        dispatch({ type: "select-stage", stageIndex: stageIndex() + 1 })
                      }
                      onRunComplete={onRunComplete}
                      onRequestRules={focusRules}
                      onSubmit={submitCurrentStage}
                      passed={passedStages().includes(stageIndex())}
                      ready={stageReady()}
                      seeds={stageSeeds()}
                      stage={stageIndex() as 1 | 2 | 3 | 4}
                      submitting={submitting()}
                      waitingNote={waitingNote()}
                    />
                  </Show>
                  <Loading
                    fallback={
                      <p class="home-loading" role="status">
                        正在加载回放…
                      </p>
                    }
                  >
                    <Show when={stageIndex() === 5}>
                      <DeliveryStageScene
                        mode={deliveryMode()}
                        delivery={deliveryDraft().delivery}
                        pair={deliveryDraft().pair}
                      />
                    </Show>
                    <Show when={stageIndex() === 6}>
                      <PrepStageScene prep={prepDraft().prep} />
                    </Show>
                  </Loading>
                </section>

                <LunchStageDock
                  attemptsOf={project.attemptsOf}
                  dispatch={dispatch}
                  finalDraft={finalDraft()}
                  highlighted={dockHighlight()}
                  intakeDraft={intakeDraft()}
                  loadError={project.loadError}
                  manualDraft={manualDraft()}
                  manualReport={manualReport()}
                  onCollapse={() => setDockCollapsed(true)}
                  outcomeForStage={outcomeForStage}
                  passedStages={passedStages()}
                  projectLoaded={project.projectLoaded}
                  production={{
                    delivery: deliveryDraft(),
                    prep: prepDraft(),
                    deliveryMode: deliveryMode(),
                    onDeliveryMode: setDeliveryMode,
                  }}
                  queueDraft={queueDraft()}
                  recordHint={project.recordHint}
                  stage={stage()}
                  stageIndex={stageIndex()}
                  state={state()}
                  submitError={submitError()}
                  submitJudge={(index, draft) => void submitJudge(index, draft)}
                  submitting={submitting()}
                  summaryFor={summaryFor}
                />

                <Show when={dockCollapsed()}>
                  <Hint
                    aria-label="打开右栏"
                    class="lunch-stage-dock-reopen lab-dock-reopen"
                    content="打开右栏"
                    onClick={() => setDockCollapsed(false)}
                    type="button"
                  >
                    <Icon name="chevron-left" size={14} />
                    <span>右栏</span>
                  </Hint>
                </Show>

                <MobileActionBar class="lunch-mobile-actions">
                  <button
                    class="button button-secondary"
                    onClick={() => selectMobilePanel(mobilePanel() === "stage" ? "rules" : "stage")}
                    type="button"
                  >
                    {mobilePanel() === "stage" ? "编辑规则" : "回到运行"}
                  </button>
                  <Show when={stageIndex() <= 4 || mobilePanel() === "stage"}>
                    <Button
                      class="button button-primary"
                      disabled={!canSubmitCurrentStage()}
                      onClick={submitCurrentStage}
                      type="button"
                    >
                      {submitting() ? "正在提交…" : stageIndex() === 1 ? "提交本关" : "提交判题"}
                    </Button>
                  </Show>
                </MobileActionBar>
              </main>
            </Show>
          )}
        </Show>
      </LabPageShell>
    </AppPageLayout>
  );
}
