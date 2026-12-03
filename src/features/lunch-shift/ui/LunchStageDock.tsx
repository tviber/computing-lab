import { Button } from "@ui-sdk/solid/button";
import { Show } from "solid-js";
import { DismissibleAlert } from "../../../shared/ui/DismissibleAlert";
import { Hint } from "../../../shared/ui/Hint";
import { Icon } from "../../../shared/ui/Icon";
import { StageBrief } from "../../../shared/lab/StageBrief";
import type {
  DeliveryDraft,
  PrepDraft,
  FullAutoDraft,
  LunchDraft,
  LunchJudgeResult,
  LunchProjectExtras,
  LunchTestSummary,
  ManualShiftDraft,
  QueueDraft,
  StoveDraft,
} from "../domain/protocol.ts";
import type { RushReport } from "../domain/rushGame.ts";
import { MANUAL_PASS_ON_TIME, type LunchStageDef } from "../domain/stages.ts";
import type { LunchLessonAction, LunchLessonState } from "../lesson/state.ts";
import { FullAutoDock } from "./FullAutoDock.tsx";
import { PriorityDock } from "./PriorityDock.tsx";
import { StoveDock } from "./StoveDock.tsx";
import { DeliveryRuleDock, PrepRuleDock, type DeliveryMode } from "./ProductionRuleDock.tsx";

type StageSummaryKey = keyof LunchProjectExtras["runSummaries"];

export type LunchStageDockProps = {
  stage: LunchStageDef | undefined;
  stageIndex: number;
  state: LunchLessonState;
  projectLoaded: boolean;
  loadError: string | null;
  submitting: boolean;
  passedStages: number[];
  manualReport: RushReport | null;
  submitError: string | null;
  manualDraft: ManualShiftDraft;
  intakeDraft: StoveDraft;
  queueDraft: QueueDraft;
  finalDraft: FullAutoDraft;
  production: {
    delivery: DeliveryDraft;
    prep: PrepDraft;
    deliveryMode: DeliveryMode;
    onDeliveryMode: (mode: DeliveryMode) => void;
  };
  attemptsOf: (stageIndex: number) => number;
  recordHint: (stageIndex: number, level: number) => void;
  summaryFor: (stageIndex: number, key: StageSummaryKey) => LunchTestSummary | null | undefined;
  outcomeForStage: (stageIndex: number) => LunchJudgeResult | null;
  highlighted: boolean;
  dispatch: (action: LunchLessonAction) => void;
  onCollapse: () => void;
  submitJudge: (stageIndex: number, draft: LunchDraft) => void;
};

export function LunchStageDock(props: LunchStageDockProps) {
  return (
    <aside
      aria-label="规则和结果"
      class={`lunch-stage-dock lab-dock${props.highlighted ? " is-highlighted" : ""}`}
      id="lunch-rules-panel"
    >
      <header class="lunch-stage-dock-head">
        <div class="lunch-stage-dock-head-row">
          <strong>{props.stage?.title ?? "餐馆系统"}</strong>
          <Hint
            aria-label="收起右栏，先看舞台"
            class="lunch-stage-dock-toggle"
            content="收起右栏，先看舞台"
            onClick={props.onCollapse}
            side="left"
            type="button"
          >
            收起
            <Icon name="chevron-right" size={14} />
          </Hint>
        </div>
        <p>左边是店，右边写规则、看成绩。1 拍 = 0.1 秒。</p>
      </header>
      <div class="lunch-stage-dock-scroll">
        <div class="lunch-stage-dock-content">
          <Show when={props.stage}>
            {(current) => (
              <StageBrief
                hints={current().hints ?? []}
                judgeNoteTitle="怎么算过关"
                judgeNote={current().judgeNote}
                attempts={props.attemptsOf(current().index)}
                onHintOpen={(level) => props.recordHint(current().index, level)}
                passed={props.passedStages.includes(current().index)}
                takeawayTitle="记住这句"
                takeaway={current().takeaway}
                task={current().task}
                taskTitle="怎么玩"
              />
            )}
          </Show>

          <Show when={props.state.message}>
            {(message) => (
              <DismissibleAlert onDismiss={() => props.dispatch({ type: "dismiss-message" })}>
                {message()}
              </DismissibleAlert>
            )}
          </Show>
          <Show when={props.loadError ?? props.submitError}>
            {(error) => (
              <p class="test-error" role="alert">
                {error()}
              </p>
            )}
          </Show>
          <Show when={!props.projectLoaded && !props.loadError}>
            <p class="home-loading" role="status">
              正在载入…
            </p>
          </Show>

          <Show when={props.projectLoaded && props.stageIndex === 1}>
            <section class="lunch-manual-dock" aria-label="手动午市提交">
              <p>这关不写代码。点小票下锅，菜好了再点小票送餐。跑完这一轮就能提交。</p>
              <div class="lunch-stage-dock-actions">
                <Button
                  class="button button-primary"
                  disabled={
                    props.submitting ||
                    props.manualDraft.actions.length === 0 ||
                    !props.manualReport
                  }
                  onClick={() => props.submitJudge(1, props.manualDraft)}
                  type="button"
                >
                  {props.submitting ? "正在提交…" : "提交本关"}
                </Button>
                <span class="lunch-dock-note">
                  过关：跑完整轮，8 单里准时送到至少 {MANUAL_PASS_ON_TIME} 单。
                </span>
              </div>
              <Show when={props.manualReport}>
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
              <Show when={props.outcomeForStage(1)?.testSummary.kind === "manual"}>
                <p
                  class={
                    props.outcomeForStage(1)?.passed ? "lunch-feedback success" : "lunch-feedback"
                  }
                >
                  {props.outcomeForStage(1)?.passed
                    ? "成绩记下了。下一关去写 B 灶的规则，让加急单和快菜先走。"
                    : `这轮没过：8 单里至少要有 ${MANUAL_PASS_ON_TIME} 单准时。再开一局。`}
                </p>
              </Show>
            </section>
          </Show>

          <Show when={props.projectLoaded && props.stageIndex === 2}>
            <StoveDock
              draft={props.intakeDraft}
              onChange={(draft) => props.dispatch({ type: "update-intake", draft })}
              onSubmit={() => props.submitJudge(2, props.intakeDraft)}
              result={props.summaryFor(2, "intake") ?? null}
              submitting={props.submitting}
            />
          </Show>

          <Show when={props.projectLoaded && props.stageIndex === 3}>
            <PriorityDock
              draft={props.queueDraft}
              onChange={(draft) => props.dispatch({ type: "update-queue", draft })}
              onSubmit={() => props.submitJudge(3, props.queueDraft)}
              passed={props.passedStages.includes(3)}
              result={props.summaryFor(3, "queue") ?? null}
              submitting={props.submitting}
            />
          </Show>

          <Show when={props.projectLoaded && props.stageIndex === 4}>
            <FullAutoDock
              draft={props.finalDraft}
              onChange={(draft) => props.dispatch({ type: "update-final", draft })}
              onSubmit={() => props.submitJudge(4, props.finalDraft)}
              result={props.summaryFor(4, "final") ?? null}
              submitting={props.submitting}
            />
          </Show>
          <Show when={props.projectLoaded && props.stageIndex === 5}>
            <DeliveryRuleDock
              draft={props.production.delivery}
              mode={props.production.deliveryMode}
              passed={props.passedStages.includes(5)}
              result={props.summaryFor(5, "delivery")}
              submitting={props.submitting}
              onMode={props.production.onDeliveryMode}
              onChange={(draft) => props.dispatch({ type: "update-delivery", draft })}
              onSubmit={() => props.submitJudge(5, props.production.delivery)}
              onNext={() => props.dispatch({ type: "select-stage", stageIndex: 6 })}
            />
          </Show>
          <Show when={props.projectLoaded && props.stageIndex === 6}>
            <PrepRuleDock
              draft={props.production.prep}
              result={props.summaryFor(6, "prep")}
              submitting={props.submitting}
              onChange={(draft) => props.dispatch({ type: "update-prep", draft })}
              onSubmit={() => props.submitJudge(6, props.production.prep)}
            />
          </Show>
        </div>
      </div>
    </aside>
  );
}
