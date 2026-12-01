import { Button } from "@ui-sdk/solid/button";
import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack } from "solid-js";
import { labMetadata, labStageTitle } from "../../../shared/lab/labMetadata";
import { createReducer } from "../../../shared/lab/createReducer";
import { LabPageShell } from "../../../shared/lab/LabPageShell";
import { useLabRuntime } from "../../../shared/lab/runtime";
import { StageBrief } from "../../../shared/lab/StageBrief";
import { OptionalChallengeGroup, StageLink } from "../../../shared/lab/StageRail";
import { LabSaveIndicator, useLabSession } from "../../../shared/lab/useLabSession";
import { AppPageLayout } from "../../../shared/layout/AppTopbar";
import { DismissibleAlert } from "../../../shared/ui/DismissibleAlert";
import { Icon } from "../../../shared/ui/Icon";
import { MobileActionBar } from "../../../shared/ui/MobileActionBar";
import type { CompensateLateOrder } from "../domain/compensate.ts";
import { compensateLateOrdersFromRush } from "../domain/compensate.ts";
import type {
  FullAutoDraft,
  StoveDraft,
  CompensateDraft,
  LunchDraft,
  LunchJudgeResult,
  LunchProjectExtras,
  LunchProjectPayload,
  ManualShiftDraft,
  QueueDraft,
} from "../domain/protocol.ts";
import type { RushReport, RushState } from "../domain/rushGame.ts";
import { finalRushSeeds, practiceRushSeeds, simulateRush } from "../domain/rushScenario.ts";
import { baselineStoveTable, STOVE_STARTER_CODE } from "../domain/stove.ts";
import { LUNCH_STAGES, lunchStageAffectedByReset, MANUAL_PASS_ON_TIME } from "../domain/stages.ts";
import {
  createLunchLessonState,
  draftOf,
  isStageUnlocked,
  stageOf,
  transitionLunchLesson,
  type LunchLessonAction,
  type LunchLessonState,
} from "../lesson/state.ts";
import { CompensatePanel } from "./CompensatePanel.tsx";
import { FullAutoDock } from "./FullAutoDock.tsx";
import { StoveDock } from "./StoveDock.tsx";
import { PriorityDock, QUEUE_STARTER } from "./PriorityDock.tsx";
import { warmPyodide } from "./pyodideRunner.ts";
import { RushGame, type RushStageAutomation } from "./RushGame.tsx";
import "./lunchShift.css";
import "./lunchStageLayout.css";

const MAIN_STAGES = LUNCH_STAGES.filter((stage) => stage.index !== 5);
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
  const [stageFiveOrders, setStageFiveOrders] = createSignal<CompensateLateOrder[] | null>(null);
  const [stageFiveReport, setStageFiveReport] = createSignal<RushReport | null>(null);
  const [dockHighlight, setDockHighlight] = createSignal(false);
  const [mobilePanel, setMobilePanel] = createSignal<MobilePanel>("stage");
  let dockHighlightTimer: number | undefined;
  onCleanup(() => window.clearTimeout(dockHighlightTimer));

  const stage = createMemo(() => stageOf(state()));
  const stageIndex = () => (stage()?.index ?? 1) as 1 | 2 | 3 | 4 | 5;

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
      setStageFiveOrders(null);
      setStageFiveReport(null);
      setSubmitError(null);
      setMobilePanel(state().stageIndex === 5 ? "rules" : "stage");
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
  const compensateDraft = () => draftOf(state(), 5) as CompensateDraft;

  const untouched = (code: string, starter: string) =>
    !code.trim() || code.trim() === starter.trim();
  const assignmentReady = (code: string, table: StoveDraft["assignment"]) =>
    table !== null || untouched(code, STOVE_STARTER_CODE);
  const priorityReady = (code: string, table: QueueDraft["priority"]) =>
    table !== null || untouched(code, QUEUE_STARTER);
  const finalOrders = () => state().aiOrders ?? [];
  const stageSeeds = () =>
    stageIndex() >= 4
      ? finalRushSeeds(finalOrders())
      : stageIndex() >= 2
        ? practiceRushSeeds()
        : undefined;
  const stageAutomation = (): RushStageAutomation => {
    if (stageIndex() === 1)
      return { intake: "auto", kitchen: "manual", delivery: "manual", priority: null };
    const final = stageIndex() >= 4;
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
    if (stageIndex() >= 4)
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
  };
  const canSubmitCurrentStage = () => {
    if (submitting()) return false;
    if (stageIndex() === 1) return manualDraft().actions.length > 0 && Boolean(manualReport());
    if (stageIndex() === 2) return intakeDraft().assignment !== null;
    if (stageIndex() === 3) return queueDraft().priority !== null;
    if (stageIndex() === 4)
      return finalDraft().assignment !== null && finalDraft().priority !== null;
    return false;
  };

  const finalReplay = createMemo(() =>
    simulateRush(finalRushSeeds(finalOrders()), finalDraft().assignment, finalDraft().priority),
  );
  const compensationReady = () => {
    const status = state().saveStatusByStage[4];
    return stageReady() && (status === undefined || status === "saved") && finalOrders().length > 0;
  };
  const compensationOrders = () =>
    stageFiveOrders() ?? compensateLateOrdersFromRush(finalReplay().state);

  const onRunComplete = (
    actions: ManualShiftDraft["actions"],
    report: RushReport,
    finalState: RushState,
  ) => {
    if (stageIndex() === 1) {
      setManualReport(report);
      dispatch({ type: "update-manual", draft: { actions } });
      return;
    }
    if (stageIndex() === 5) {
      setStageFiveReport(report);
      setStageFiveOrders(compensateLateOrdersFromRush(finalState));
    }
  };

  return (
    <AppPageLayout
      class={`lunch-lab mobile-panel-${mobilePanel()}`}
      topbar={<LabSaveIndicator controls={session.saveIndicator} />}
      topbarProps={{ title: labStageTitle("lunch-shift", stage()?.title) }}
    >
      <LabPageShell
        collapsedLabel={stage() ? `第 ${stage()!.index} 关` : undefined}
        labId="lunch-shift"
        rail={
          <aside aria-label="关卡进度" class="lab-rail">
            <p class="eyebrow">{labMetadata["lunch-shift"].title}</p>
            <ol>
              <For each={MAIN_STAGES}>
                {(item) => (
                  <>
                    <li>
                      <StageLink
                        active={item.index === state().stageIndex}
                        onSelect={() => dispatch({ type: "select-stage", stageIndex: item.index })}
                        passed={passedStages().includes(item.index)}
                        title={item.title}
                        unlocked={isStageUnlocked(state(), item.index)}
                      />
                    </li>
                    <Show when={item.index === 4}>
                      <li class="stage-branch-item">
                        <OptionalChallengeGroup
                          open={state().stageIndex === 5}
                          passedCount={passedStages().includes(5) ? 1 : 0}
                          totalCount={1}
                        >
                          <li>
                            <StageLink
                              active={state().stageIndex === 5}
                              onSelect={() => dispatch({ type: "select-stage", stageIndex: 5 })}
                              optional
                              passed={passedStages().includes(5)}
                              title="补偿问题单"
                              unlocked={isStageUnlocked(state(), 5)}
                            />
                          </li>
                        </OptionalChallengeGroup>
                      </li>
                    </Show>
                  </>
                )}
              </For>
            </ol>
          </aside>
        }
        resetControls={project.resetControls}
      >
        <Show keyed when={String(project.saveGeneration)}>
          {(_) => (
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
              <section aria-label="餐馆舞台" class="lunch-stage-shell" id="lunch-stage-panel">
                <RushGame
                  automation={stageAutomation()}
                  onNextStage={
                    stageIndex() < 5
                      ? () => dispatch({ type: "select-stage", stageIndex: stageIndex() + 1 })
                      : undefined
                  }
                  onRunComplete={onRunComplete}
                  onRequestRules={focusRules}
                  onSubmit={stageIndex() < 5 ? submitCurrentStage : undefined}
                  passed={passedStages().includes(stageIndex())}
                  ready={stageReady()}
                  seeds={stageSeeds()}
                  stage={stageIndex()}
                  submitting={submitting()}
                  waitingNote={waitingNote()}
                />
              </section>

              <aside
                aria-label="规则和结果"
                class={`lunch-stage-dock${dockHighlight() ? " is-highlighted" : ""}`}
                id="lunch-rules-panel"
              >
                <header class="lunch-stage-dock-head">
                  <div class="lunch-stage-dock-head-row">
                    <strong>{stage()?.title ?? "餐馆系统"}</strong>
                    <button
                      aria-label="收起右栏，先看舞台"
                      class="lunch-stage-dock-toggle"
                      onClick={() => setDockCollapsed(true)}
                      title="收起右栏，先看舞台"
                      type="button"
                    >
                      收起
                      <Icon name="chevron-right" size={14} />
                    </button>
                  </div>
                  <p>左边是店，右边写规则、看成绩。1 拍 = 0.1 秒。</p>
                </header>
                <div class="lunch-stage-dock-scroll">
                  <div class="lunch-stage-dock-content">
                    <Show when={stage()}>
                      {(current) => (
                        <StageBrief
                          hints={current().hints ?? []}
                          judgeNoteTitle="怎么算过关"
                          judgeNote={current().judgeNote}
                          attempts={project.attemptsOf(current().index)}
                          onHintOpen={(level) => project.recordHint(current().index, level)}
                          passed={passedStages().includes(current().index)}
                          takeawayTitle="记住这句"
                          takeaway={current().takeaway}
                          task={current().task}
                          taskTitle="怎么玩"
                        />
                      )}
                    </Show>

                    <Show when={state().message}>
                      {(message) => (
                        <DismissibleAlert onDismiss={() => dispatch({ type: "dismiss-message" })}>
                          {message()}
                        </DismissibleAlert>
                      )}
                    </Show>
                    <Show when={project.loadError ?? submitError()}>
                      {(error) => (
                        <p class="test-error" role="alert">
                          {error()}
                        </p>
                      )}
                    </Show>
                    <Show when={!project.projectLoaded && !project.loadError}>
                      <p class="home-loading" role="status">
                        正在载入…
                      </p>
                    </Show>

                    <Show when={project.projectLoaded && stageIndex() === 1}>
                      <section class="lunch-manual-dock" aria-label="手动午市提交">
                        <p>这关不写代码。点小票下锅，菜好了再点小票送餐。跑完这一轮就能提交。</p>
                        <div class="lunch-stage-dock-actions">
                          <Button
                            class="button button-primary"
                            disabled={
                              submitting() || manualDraft().actions.length === 0 || !manualReport()
                            }
                            onClick={() => void submitJudge(1, manualDraft())}
                            type="button"
                          >
                            {submitting() ? "正在提交…" : "提交本关"}
                          </Button>
                          <span class="lunch-dock-note">
                            过关：跑完整轮，8 单里准时送到至少 {MANUAL_PASS_ON_TIME} 单。
                          </span>
                        </div>
                        <Show when={manualReport()}>
                          {(report) => (
                            <div class="lunch-dock-metrics" role="status">
                              <span>
                                <strong>{report().onTime}</strong>准时
                              </span>
                              <span>
                                <strong>{report().late}</strong>晚送
                              </span>
                              <span>
                                <strong>{report().lost}</strong>离席
                              </span>
                              <span>
                                <strong>{report().mistakes}</strong>错单
                              </span>
                            </div>
                          )}
                        </Show>
                        <Show when={outcomeForStage(1)?.testSummary.kind === "manual"}>
                          <p
                            class={
                              outcomeForStage(1)?.passed
                                ? "lunch-feedback success"
                                : "lunch-feedback"
                            }
                          >
                            {outcomeForStage(1)?.passed
                              ? "成绩记下了。下一关去写 B 灶的规则，让加急单和快菜先走。"
                              : `这轮没过：8 单里至少要有 ${MANUAL_PASS_ON_TIME} 单准时。再开一局。`}
                          </p>
                        </Show>
                      </section>
                    </Show>

                    <Show when={project.projectLoaded && stageIndex() === 2}>
                      <StoveDock
                        draft={intakeDraft()}
                        onChange={(draft) => dispatch({ type: "update-intake", draft })}
                        onSubmit={() => void submitJudge(2, intakeDraft())}
                        result={summaryFor(2, "intake")}
                        submitting={submitting()}
                      />
                    </Show>

                    <Show when={project.projectLoaded && stageIndex() === 3}>
                      <PriorityDock
                        draft={queueDraft()}
                        onChange={(draft) => dispatch({ type: "update-queue", draft })}
                        onSubmit={() => void submitJudge(3, queueDraft())}
                        passed={passedStages().includes(3)}
                        result={summaryFor(3, "queue")}
                        submitting={submitting()}
                      />
                    </Show>

                    <Show when={project.projectLoaded && stageIndex() === 4}>
                      <FullAutoDock
                        draft={finalDraft()}
                        onChange={(draft) => dispatch({ type: "update-final", draft })}
                        onSubmit={() => void submitJudge(4, finalDraft())}
                        result={summaryFor(4, "final")}
                        submitting={submitting()}
                      />
                    </Show>

                    <Show when={project.projectLoaded && stageIndex() === 5}>
                      <Show when={!compensationReady()}>
                        <p class="lunch-dock-note">
                          先回第 4 关把规则跑通、存好。第 5 关只认那一轮晚市的结果。
                        </p>
                      </Show>
                      <Show when={compensationReady()}>
                        <CompensatePanel
                          draft={compensateDraft()}
                          onChange={(draft) => dispatch({ type: "update-compensate", draft })}
                          orders={compensationOrders()}
                          runReport={stageFiveReport() ?? finalReplay().report}
                          onSubmit={() => void submitJudge(5, compensateDraft())}
                          result={summaryFor(5, "compensate")}
                          submitted={passedStages().includes(5)}
                          submitting={submitting()}
                        />
                      </Show>
                    </Show>
                  </div>
                </div>
              </aside>

              <Show when={dockCollapsed()}>
                <button
                  aria-label="打开右栏"
                  class="lunch-stage-dock-reopen"
                  onClick={() => setDockCollapsed(false)}
                  title="打开右栏"
                  type="button"
                >
                  <Icon name="chevron-left" size={14} />
                  <span>右栏</span>
                </button>
              </Show>

              <MobileActionBar class="lunch-mobile-actions">
                <button
                  class="button button-secondary"
                  onClick={() => selectMobilePanel(mobilePanel() === "stage" ? "rules" : "stage")}
                  type="button"
                >
                  {mobilePanel() === "stage" ? "编辑规则" : "回到运行"}
                </button>
                <Button
                  class="button button-primary"
                  disabled={
                    stageIndex() === 5
                      ? submitting() ||
                        !compensationReady() ||
                        compensateDraft().compensate === null
                      : !canSubmitCurrentStage()
                  }
                  onClick={() => {
                    if (stageIndex() === 5) {
                      void submitJudge(5, compensateDraft());
                      return;
                    }
                    submitCurrentStage();
                  }}
                  type="button"
                >
                  {submitting() ? "正在提交…" : stageIndex() === 1 ? "提交本关" : "提交判题"}
                </Button>
              </MobileActionBar>
            </main>
          )}
        </Show>
      </LabPageShell>
    </AppPageLayout>
  );
}
