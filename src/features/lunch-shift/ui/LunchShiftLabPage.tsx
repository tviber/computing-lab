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
import type { IntakeObservation } from "../domain/aiIntake.ts";
import type { CompensateLateOrder } from "../domain/compensate.ts";
import { compensateLateOrdersFromRush } from "../domain/compensate.ts";
import type {
  AiDraft,
  AiIntakeDraft,
  CompensateDraft,
  LunchDraft,
  LunchJudgeResult,
  LunchProjectExtras,
  LunchProjectPayload,
  LunchRushOrder,
  ManualShiftDraft,
  QueueDraft,
} from "../domain/protocol.ts";
import type { RushReport, RushState } from "../domain/rushGame.ts";
import {
  finalRushSeeds,
  finalRushSeedsFromResults,
  intakeRushSeeds,
  intakeRushSeedsFromResults,
} from "../domain/rushScenario.ts";
import { INTAKE_SCENARIO } from "../domain/scenarios.ts";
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
import { FullAutoDock, type FullAutoPrepared } from "./FullAutoDock.tsx";
import { IntakeDock, type IntakePrepared } from "./IntakeDock.tsx";
import { PriorityDock, type PriorityPrepared } from "./PriorityDock.tsx";
import { warmPyodide } from "./pyodideRunner.ts";
import { RushGame, type RushStageAutomation } from "./RushGame.tsx";
import "./lunchShift.css";
import "./lunchStageLayout.css";

const MAIN_STAGES = LUNCH_STAGES.filter((stage) => stage.index !== 5);

function observationMap(
  observations: Record<string, IntakeObservation> | undefined,
): ReadonlyMap<string, IntakeObservation> | undefined {
  if (!observations || Object.keys(observations).length === 0) return undefined;
  return new Map(Object.entries(observations));
}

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
  const [intakePrepared, setIntakePrepared] = createSignal<IntakePrepared | null>(null);
  const [priorityPrepared, setPriorityPrepared] = createSignal<PriorityPrepared | null>(null);
  const [fullAutoPrepared, setFullAutoPrepared] = createSignal<FullAutoPrepared | null>(null);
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
      setIntakePrepared(null);
      setPriorityPrepared(null);
      setFullAutoPrepared(null);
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
  const intakeDraft = () => draftOf(state(), 2) as AiIntakeDraft;
  const queueDraft = () => draftOf(state(), 3) as QueueDraft;
  const finalDraft = () => draftOf(state(), 4) as AiDraft;
  const compensateDraft = () => draftOf(state(), 5) as CompensateDraft;

  const stageTwoReady = () => {
    const prepared = intakePrepared();
    return (
      prepared !== null &&
      prepared.draft.confirmCode === intakeDraft().confirmCode &&
      prepared.draft.results !== null
    );
  };
  const stageThreeReady = () => {
    const prepared = priorityPrepared();
    return prepared !== null && prepared.draft.code === queueDraft().code;
  };
  const stageFourReady = () => {
    const prepared = fullAutoPrepared();
    return (
      prepared !== null &&
      prepared.draft.confirmCode === finalDraft().confirmCode &&
      prepared.draft.queueCode === finalDraft().queueCode &&
      prepared.draft.results !== null &&
      prepared.draft.priority !== null
    );
  };

  const stageTwoSeeds = () =>
    stageTwoReady() ? intakeRushSeeds(observationMap(intakePrepared()?.observations)) : undefined;
  const stageThreeSeeds = () => {
    const observations = observationMap(intakePrepared()?.observations);
    return observations
      ? intakeRushSeeds(observations)
      : intakeRushSeedsFromResults(intakeDraft().results);
  };
  const finalOrders = (): LunchRushOrder[] => {
    const orders = state().aiOrders;
    if (orders && orders.length > 0) return orders;
    return INTAKE_SCENARIO.orders.map(({ id, request, expected }) => ({
      id,
      request,
      trueDish: expected!.item,
      urgent: expected!.urgent,
    }));
  };
  const stageFourSeeds = () =>
    stageFourReady()
      ? finalRushSeeds(finalOrders(), observationMap(fullAutoPrepared()?.observations))
      : undefined;
  const stageFiveSeeds = () =>
    fullAutoPrepared() !== null
      ? finalRushSeeds(finalOrders(), observationMap(fullAutoPrepared()!.observations))
      : finalRushSeedsFromResults(finalOrders(), finalDraft().results);

  const stageAutomation = (): RushStageAutomation => {
    if (stageIndex() === 1) {
      return { intake: "manual", kitchen: "manual", delivery: "manual", priority: null };
    }
    if (stageIndex() === 2) {
      return { intake: "auto", kitchen: "manual", delivery: "manual", priority: null };
    }
    if (stageIndex() === 3) {
      return {
        intake: "auto",
        kitchen: "priority",
        delivery: "manual",
        priority: priorityPrepared()?.table ?? queueDraft().priority,
      };
    }
    return {
      intake: "auto",
      kitchen: "priority",
      delivery: "auto",
      priority: fullAutoPrepared()?.table ?? finalDraft().priority,
    };
  };

  const stageSeeds = () => {
    if (stageIndex() === 2) return stageTwoSeeds();
    if (stageIndex() === 3) return stageThreeSeeds();
    if (stageIndex() === 4) return stageFourSeeds();
    if (stageIndex() === 5) return stageFiveSeeds();
    return undefined;
  };

  const stageReady = () => {
    if (stageIndex() === 2) return stageTwoReady();
    if (stageIndex() === 3) return stageThreeReady();
    if (stageIndex() === 4) return stageFourReady();
    return true;
  };

  const waitingNote = () =>
    stageIndex() === 2
      ? "AI 接单台会在本地模型就绪后自动接入舞台，先观察三根匹配条。"
      : stageIndex() === 3
        ? "先在右侧运行 priority，两口灶才会按你的规则排单。"
        : stageIndex() === 4
          ? "先在右侧把 need_confirm 与 priority 同时挂载到舞台。"
          : "";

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
                    <Show when={item.index === 3}>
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
                          这一关不需要写代码。开店后亲手接单、下锅、送餐；跑完一分钟，提交这一轮的真实决策时间线。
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
                            这一轮已经记录。下一关会让 AI 接管前台，但厨房仍由你手动操作。
                          </p>
                        </Show>
                      </section>
                    </Show>

                    <Show when={project.projectLoaded && stageIndex() === 2}>
                      <IntakeDock
                        draft={intakeDraft()}
                        onChange={(draft) => dispatch({ type: "update-intake", draft })}
                        onPrepared={setIntakePrepared}
                        onSubmit={() => void submitJudge(2, intakeDraft())}
                        orders={INTAKE_SCENARIO.orders}
                        result={summaryFor(2, "intake")}
                        submitting={submitting()}
                      />
                    </Show>

                    <Show when={project.projectLoaded && stageIndex() === 3}>
                      <PriorityDock
                        draft={queueDraft()}
                        onChange={(draft) => dispatch({ type: "update-queue", draft })}
                        onPrepared={setPriorityPrepared}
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
                        onPrepared={setFullAutoPrepared}
                        onSubmit={() => void submitJudge(4, finalDraft())}
                        orders={finalOrders()}
                        result={summaryFor(4, "final")}
                        submitting={submitting()}
                      />
                    </Show>

                    <Show when={project.projectLoaded && stageIndex() === 5}>
                      <CompensatePanel
                        draft={compensateDraft()}
                        onChange={(draft) => dispatch({ type: "update-compensate", draft })}
                        orders={stageFiveOrders() ?? undefined}
                        runReport={stageFiveReport()}
                        onSubmit={() => void submitJudge(5, compensateDraft())}
                        result={summaryFor(5, "compensate")}
                        submitted={passedStages().includes(5)}
                        submitting={submitting()}
                      />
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
