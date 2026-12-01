import { useSearchParams } from "@solidjs/router";
import { createMemo, createSignal, For, Match, Show, Switch, untrack } from "solid-js";
import { useLabRuntime } from "../../../shared/lab/runtime";
import { createReducer } from "../../../shared/lab/createReducer";
import { LabSaveIndicator, useLabSession } from "../../../shared/lab/useLabSession";
import { LabPageShell } from "../../../shared/lab/LabPageShell";
import { labMetadata, labStageTitle } from "../../../shared/lab/labMetadata";
import { StageRail } from "../../../shared/lab/StageRail";
import { AppPageLayout } from "../../../shared/layout/AppTopbar";
import { DismissibleAlert } from "../../../shared/ui/DismissibleAlert";
import { Icon } from "../../../shared/ui/Icon";
import { HintDisclosure } from "../../../shared/ui/HintDisclosure";
import { MathText } from "../../../shared/ui/MathFormula";
import { Disclosure } from "../../../shared/ui/Disclosure";
import {
  MAX_SAMPLE_SIZE,
  evaluateManualWeights,
  trainLogisticRegression,
} from "../domain/logisticRegression.ts";
import type {
  DerivationDraft,
  HackDraft,
  LogisticRegressionDraft,
  LogisticRegressionJudgeResult,
  LogisticRegressionProjectExtras,
  RedTeamDraft,
  TrainDraft,
  WeightsDraft,
} from "../domain/protocol.ts";
import {
  checkRedTeamHam,
  checkRedTeamSpam,
  createRedTeamClassifier,
  DEFENDER_MESSAGES,
  HACK_TARGETS,
  inspectVariant,
  KEYWORD_BLACKLIST,
} from "../domain/smsDefense.ts";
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
import { DerivationPanel } from "./DerivationPanel.tsx";
import { HackPanel } from "./HackPanel.tsx";
import { PhoneStage, type PhoneSms } from "./PhoneStage.tsx";
import { RedTeamPanel } from "./RedTeamPanel.tsx";
import { StageIntro } from "./StageIntro.tsx";
import { TrainPanel } from "./TrainPanel.tsx";
import { WeightsPanel } from "./WeightsPanel.tsx";
import { WeightLossSliceExplorer } from "./WeightLossSliceExplorer.tsx";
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

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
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
  const activeIndex = () => stage()?.index ?? 1;
  const activeKind = () => stage()?.kind ?? "hack";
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

  /** Stage 1: the two adverts as the old keyword blocker currently sees them. */
  const hackSms = createMemo<PhoneSms[]>(() => {
    const draft = draftOf(state(), 1) as HackDraft;
    return HACK_TARGETS.map((target) => {
      const check = inspectVariant(target.id, draft.variants[target.id] ?? target.original);
      return {
        id: target.id,
        from: target.from,
        text: check.text,
        verdict: check.blocked ? "spam" : "inbox",
        note: check.blocked
          ? `老规则抓到「${check.hits.join("」「")}」`
          : check.ok
            ? `已通过过滤 · 营销词：${check.signals.join("、")}`
            : `已通过过滤，但营销词不足${
                check.lacksSignal ? `（营销词 ${check.signals.length} / 2）` : ""
              }`,
      };
    });
  });

  /** Stage 2: the six mixed messages under the student's slider weights. */
  const weightsSms = createMemo<PhoneSms[]>(() => {
    const draft = draftOf(state(), 2) as WeightsDraft;
    const evaluation = evaluateManualWeights(draft.weights, draft.bias, DEFENDER_MESSAGES, 0.5);
    return evaluation.items.map((item) => {
      const message = DEFENDER_MESSAGES.find((entry) => entry.id === item.id)!;
      return {
        id: item.id,
        from: item.label === 1 ? "未知号码" : "同学 / 学校",
        text: message.text,
        verdict: item.pred === 1 ? "spam" : "inbox",
        probability: item.probability,
        trueLabel: item.label,
        chips: [...item.activeWeights]
          .sort((left, right) => Math.abs(right.weight) - Math.abs(left.weight))
          .slice(0, 5)
          .map(({ word, weight }) => ({ word, weight })),
        note: item.correct ? undefined : item.pred === 1 ? "误拦了" : "漏掉了",
      };
    });
  });

  /** Stage 3: four validation messages judged by the model on the sliders. */
  const trainRun = createMemo(() => {
    const draft = draftOf(state(), 3) as TrainDraft;
    return trainLogisticRegression({
      trainCount: MAX_SAMPLE_SIZE,
      eta: draft.eta,
      epochs: draft.epochs,
      threshold: 0.5,
    });
  });

  const trainSms = createMemo<PhoneSms[]>(() => {
    const predictions = trainRun().valPredictions;
    const spam = predictions.filter((item) => item.label === 1).slice(0, 2);
    const ham = predictions.filter((item) => item.label === 0).slice(0, 2);
    return [...spam, ...ham].map((item) => ({
      id: `val-${item.id}`,
      from: item.label === 1 ? "未知号码" : "日常联系人",
      text: item.text,
      verdict: item.pred === 1 ? "spam" : "inbox",
      probability: item.probability,
      trueLabel: item.label,
    }));
  });

  /** Stage 4: the two red-team messages judged by the trained model. */
  const redTeamTraining = () => state().trainedSettings ?? (draftOf(state(), 3) as TrainDraft);

  const redTeamClassifier = createMemo(() => createRedTeamClassifier(redTeamTraining()));

  const redTeamSms = createMemo<PhoneSms[]>(() => {
    const draft = draftOf(state(), 4) as RedTeamDraft;
    const classifier = redTeamClassifier();
    const build = (
      id: string,
      from: string,
      role: string,
      text: string,
      check: { ok: boolean; reasons: string[]; probability: number; pred: 0 | 1 },
    ): PhoneSms => {
      const inspection = classifier.inspect(text);
      return {
        id,
        from,
        text: text.trim() || `（${role}还没写）`,
        verdict: check.pred === 1 ? "spam" : "inbox",
        probability: check.probability,
        chips: text.trim()
          ? inspection.terms
              .filter((term) => term.kind === "token")
              .slice(0, 5)
              .map((term) => ({ word: term.word, weight: term.weight }))
          : [],
        note: check.ok ? `${role}达成目标` : check.reasons[0],
      };
    };
    return [
      build(
        "redteam-spam",
        "你的广告号",
        "广告",
        draft.spam,
        checkRedTeamSpam(classifier.inspect(draft.spam)),
      ),
      build(
        "redteam-ham",
        "你的日常号",
        "正常短信",
        draft.ham,
        checkRedTeamHam(classifier.inspect(draft.ham)),
      ),
    ];
  });

  const stageFooter = () => {
    if (activeKind() === "hack") {
      return (
        <>
          <span class="lr-foot-chip">老规则只认 {KEYWORD_BLACKLIST.length} 个黑名单词</span>
          <span class="lr-foot-note">改完右边两条，点提交验收</span>
        </>
      );
    }
    if (activeKind() === "weights") {
      const evaluation = evaluateManualWeights(
        (draftOf(state(), 2) as WeightsDraft).weights,
        (draftOf(state(), 2) as WeightsDraft).bias,
        DEFENDER_MESSAGES,
        0.5,
      );
      return (
        <>
          <span class="lr-foot-chip">
            分对 {evaluation.correctCount} / {DEFENDER_MESSAGES.length}
          </span>
          <span class={`lr-foot-chip ${evaluation.emptyProbability < 0.5 ? "is-ok" : "is-warn"}`}>
            空短信 {pct(evaluation.emptyProbability)}
          </span>
        </>
      );
    }
    if (activeKind() === "train") {
      const metrics = trainRun().epochsHistory[trainRun().epochsHistory.length - 1].valMetrics;
      return (
        <>
          <span class="lr-foot-chip">
            验证集拦下 {metrics.tp} / {metrics.tp + metrics.fn}
          </span>
          <span class={`lr-foot-chip ${metrics.fp === 0 ? "is-ok" : "is-warn"}`}>
            误杀 {metrics.fp} 条
          </span>
        </>
      );
    }
    if (activeKind() === "redteam") {
      const spam = checkRedTeamSpam(
        redTeamClassifier().inspect((draftOf(state(), 4) as RedTeamDraft).spam),
      );
      const ham = checkRedTeamHam(
        redTeamClassifier().inspect((draftOf(state(), 4) as RedTeamDraft).ham),
      );
      return (
        <>
          <span class={`lr-foot-chip ${spam.ok ? "is-ok" : "is-warn"}`}>
            广告 {pct(spam.probability)}
          </span>
          <span class={`lr-foot-chip ${ham.ok ? "is-ok" : "is-warn"}`}>
            正常 {pct(ham.probability)}
          </span>
        </>
      );
    }
    return null;
  };

  const phoneSms = () => {
    switch (activeKind()) {
      case "hack":
        return hackSms();
      case "weights":
        return weightsSms();
      case "train":
        return trainSms();
      case "redteam":
        return redTeamSms();
      default:
        return [];
    }
  };

  const phoneMode = () => {
    switch (activeKind()) {
      case "hack":
        return "老旧关键词拦截器";
      case "weights":
        return "你来掌管的拦截器";
      case "train":
        return "训练中的模型";
      case "redteam":
        return "你亲手训出的模型";
      default:
        return "拦截中心";
    }
  };

  const phoneCaption = () => {
    switch (activeKind()) {
      case "hack":
        return "命中黑名单就拦，别的都不管";
      case "weights":
        return `概率到 50% 就拦 · 偏置 ${(draftOf(state(), 2) as WeightsDraft).bias.toFixed(1)}`;
      case "train":
        return `η=${(draftOf(state(), 3) as TrainDraft).eta} · ${(draftOf(state(), 3) as TrainDraft).epochs} 轮`;
      case "redteam":
        return "同一条短信，改一个词就变天";
      default:
        return "";
    }
  };

  const trainedModel = createMemo(() => {
    if (activeKind() !== "bonus" || activeIndex() !== 7) return null;
    const settings = state().trainedSettings;
    if (!settings) return null;
    return trainLogisticRegression({
      trainCount: MAX_SAMPLE_SIZE,
      eta: settings.eta,
      epochs: settings.epochs,
      threshold: 0.5,
    }).finalModel;
  });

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
        <Show keyed when={project.saveGeneration + 1}>
          <main
            aria-label="逻辑回归实验区"
            class={`lr-workspace${activeKind() === "bonus" ? " is-bonus" : ""}${
              dockCollapsed() ? " is-stage-only" : ""
            }`}
            style={{ "--lr-dock-w": `${dockWidth()}px` }}
          >
            <Show
              fallback={
                <>
                  <div class="lr-stage-shell">
                    <PhoneStage
                      caption={phoneCaption()}
                      footer={stageFooter()}
                      mode={phoneMode()}
                      selectedId={
                        activeKind() === "weights"
                          ? (draftOf(state(), 2) as WeightsDraft).selectedMsgId
                          : null
                      }
                      sms={phoneSms()}
                      onSelect={(id) =>
                        updateDraft(2, {
                          ...(draftOf(state(), 2) as WeightsDraft),
                          selectedMsgId: id,
                        })
                      }
                    />
                    <StageIntro
                      onStart={closeIntro}
                      open={introOpen()}
                      passed={activePassed()}
                      stage={stage()!}
                    />
                  </div>

                  <aside class="lr-dock lab-dock">
                    <header class="lr-dock-head">
                      <div class="lr-dock-title">
                        <p class="eyebrow">
                          第 {activeIndex()} 关 · {stage()?.englishTitle}
                        </p>
                        <strong>{stage()?.title}</strong>
                      </div>
                      <div class="lr-dock-actions">
                        <button class="lr-dock-btn" onClick={reopenIntro} type="button">
                          目标
                        </button>
                        <button
                          class="lr-dock-btn"
                          onClick={() => setDockCollapsed(true)}
                          type="button"
                        >
                          收起
                        </button>
                      </div>
                    </header>
                    <div class="lr-dock-scroll">
                      {errorBanner}
                      {hints()}
                      <Show
                        when={project.projectLoaded}
                        fallback={<p class="lr-panel-note">正在载入…</p>}
                      >
                        <Switch>
                          <Match when={activeIndex() === 1}>
                            <HackPanel
                              draft={draftOf(state(), 1) as HackDraft}
                              hasNextStage={hasNextStage()}
                              onChange={(draft) => updateDraft(1, draft)}
                              onNextStage={goNextStage}
                              onSubmit={() => void submitJudge(1, draftOf(state(), 1))}
                              passed={activePassed()}
                              result={activeResult()}
                              stage={stage()!}
                              submitting={submitting()}
                            />
                          </Match>
                          <Match when={activeIndex() === 2}>
                            <WeightsPanel
                              draft={draftOf(state(), 2) as WeightsDraft}
                              hasNextStage={hasNextStage()}
                              onChange={(draft) => updateDraft(2, draft)}
                              onNextStage={goNextStage}
                              onSubmit={() => void submitJudge(2, draftOf(state(), 2))}
                              passed={activePassed()}
                              result={activeResult()}
                              stage={stage()!}
                              submitting={submitting()}
                            />
                          </Match>
                          <Match when={activeIndex() === 3}>
                            <TrainPanel
                              draft={draftOf(state(), 3) as TrainDraft}
                              hasNextStage={hasNextStage()}
                              onChange={(draft) => updateDraft(3, draft)}
                              onNextStage={goNextStage}
                              onSubmit={() => void submitJudge(3, draftOf(state(), 3))}
                              passed={activePassed()}
                              result={activeResult()}
                              stage={stage()!}
                              submitting={submitting()}
                            />
                          </Match>
                          <Match when={activeIndex() === 4}>
                            <RedTeamPanel
                              draft={draftOf(state(), 4) as RedTeamDraft}
                              hasNextStage={hasNextStage()}
                              onChange={(draft) => updateDraft(4, draft)}
                              onNextStage={goNextStage}
                              onSubmit={() => void submitJudge(4, draftOf(state(), 4))}
                              passed={activePassed()}
                              result={activeResult()}
                              stage={stage()!}
                              submitting={submitting()}
                              training={redTeamTraining()}
                            />
                          </Match>
                        </Switch>
                      </Show>
                    </div>
                  </aside>

                  <button
                    aria-label="打开右侧面板"
                    class="lr-dock-reopen lab-dock-reopen"
                    onClick={() => setDockCollapsed(false)}
                    title="打开右侧面板"
                    type="button"
                  >
                    <Icon name="chevron-left" size={14} />
                    <span>右栏</span>
                  </button>
                  <div
                    aria-hidden="true"
                    class="lr-resizer"
                    onPointerDown={onResizeDown}
                    onPointerMove={onResizeMove}
                    onPointerUp={onResizeUp}
                  />
                </>
              }
              when={activeKind() === "bonus"}
            >
              <div class="lr-bonus-shell">
                <div class="lr-bonus-scroll">
                  {errorBanner}
                  <DerivationPanel
                    draft={draftOf(state(), activeIndex()) as DerivationDraft}
                    hasNextStage={hasNextStage()}
                    onChange={(draft) => updateDraft(activeIndex(), draft)}
                    onNextStage={goNextStage}
                    onSubmit={() =>
                      void submitJudge(activeIndex(), draftOf(state(), activeIndex()))
                    }
                    passed={activePassed()}
                    result={activeResult()}
                    stage={stage()!}
                    submitting={submitting()}
                  >
                    <Show when={trainedModel()}>
                      {(model) => (
                        <Disclosure
                          panelClass="lr-bonus-slice"
                          summary="下坡试验台：亲手推一格权重"
                        >
                          <WeightLossSliceExplorer trainedModel={model()} />
                        </Disclosure>
                      )}
                    </Show>
                  </DerivationPanel>
                </div>
              </div>
            </Show>
          </main>
        </Show>
      </LabPageShell>
    </AppPageLayout>
  );
}
