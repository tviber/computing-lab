import { Button } from "@ui-sdk/solid/button";
import { createEffect, createMemo, createSignal, For, Show, untrack } from "solid-js";
import { labMetadata, labStageTitle } from "../../../shared/lab/labMetadata";
import { createReducer } from "../../../shared/lab/createReducer";
import { LabPageShell } from "../../../shared/lab/LabPageShell";
import { useLabRuntime } from "../../../shared/lab/runtime";
import { StageBrief } from "../../../shared/lab/StageBrief";
import { OptionalChallengeGroup, StageLink } from "../../../shared/lab/StageRail";
import { LabSaveIndicator, useLabSession } from "../../../shared/lab/useLabSession";
import { AppPageLayout } from "../../../shared/layout/AppTopbar";
import { DismissibleAlert } from "../../../shared/ui/DismissibleAlert";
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
import { LUNCH_STAGES, lunchStageAffectedByReset } from "../domain/stages.ts";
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
  const waitingNote = () => "规则已修改，请先运行同步，让舞台使用这版代码。";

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
      class="lunch-lab"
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
                              title="补偿超时单"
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
              class={`lunch-workspace${dockCollapsed() ? " is-stage-only" : ""}`}
            >
              <section aria-label="餐馆舞台" class="lunch-stage-shell">
                <RushGame
                  automation={stageAutomation()}
                  onRunComplete={onRunComplete}
                  ready={stageReady()}
                  seeds={stageSeeds()}
                  stage={stageIndex()}
                  waitingNote={waitingNote()}
                />
              </section>

              <aside aria-label="规则与复盘" class="lunch-stage-dock">
                <header class="lunch-stage-dock-head">
                  <div>
                    <strong>{stage()?.title ?? "餐馆系统"}</strong>
                    <p>舞台固定在上方/左侧；这里只滚动当前关卡的工具。</p>
                  </div>
                  <button
                    class="lunch-stage-dock-toggle"
                    onClick={() => setDockCollapsed(true)}
                    type="button"
                  >
                    收起代码 · 专注舞台
                  </button>
                </header>
                <div class="lunch-stage-dock-scroll">
                  <div class="lunch-stage-dock-content">
                    <Show when={stage()}>
                      {(current) => (
                        <StageBrief
                          hints={current().hints ?? []}
                          judgeNote={current().judgeNote}
                          passed={passedStages().includes(current().index)}
                          takeaway={current().takeaway}
                          task={current().task}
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
                      <section class="lunch-manual-dock" aria-label="手动午市复盘">
                        <p>
                          这一关不需要写代码。开店后来客自动出票，亲手安排灶台与送餐顺序；跑完一分钟，提交这一轮的真实决策时间线。
                        </p>
                        <div class="lunch-stage-dock-actions">
                          <Button
                            class="button button-primary"
                            disabled={
                              submitting() || manualDraft().actions.length === 0 || !manualReport()
                            }
                            onClick={() => void submitJudge(1, manualDraft())}
                            type="button"
                          >
                            {submitting() ? "判定中…" : "提交这一轮午市"}
                          </Button>
                          <span class="lunch-dock-note">过关线：完整打烊，准时送达至少 6 单。</span>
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
                          <p class="lunch-feedback success">
                            这一轮已经记录。下一关会让自动分灶机预留快道，你继续负责送餐。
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
                          晚高峰规则已更新，请先回第 4 关运行并保存，再按同一轮结果补偿。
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
                  class="lunch-stage-dock-reopen"
                  onClick={() => setDockCollapsed(false)}
                  type="button"
                >
                  展开规则面板
                </button>
              </Show>
            </main>
          )}
        </Show>
      </LabPageShell>
    </AppPageLayout>
  );
}
