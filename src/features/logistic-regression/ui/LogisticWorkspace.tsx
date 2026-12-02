import type { JSX } from "@solidjs/web";
import { Match, Show, Switch } from "solid-js";
import { Icon } from "../../../shared/ui/Icon";
import { Hint } from "../../../shared/ui/Hint";
import { Disclosure } from "../../../shared/ui/Disclosure";
import type { TrainedModel } from "../domain/logisticRegression.ts";
import type {
  DerivationDraft,
  LogisticRegressionDraft,
  LogisticRegressionTestSummary,
  TrainingSettings,
} from "../domain/protocol.ts";
import type { LogisticRegressionStageDef, LogisticRegressionStageKind } from "../domain/stages.ts";
import { draftOf, derivationDraftOf, type LogisticRegressionLessonState } from "../lesson/state.ts";
import { DerivationPanel } from "./DerivationPanel.tsx";
import { HackPanel } from "./HackPanel.tsx";
import { PhoneStage, type PhoneSms } from "./PhoneStage.tsx";
import { RedTeamPanel } from "./RedTeamPanel.tsx";
import { StageIntro } from "./StageIntro.tsx";
import { TrainPanel } from "./TrainPanel.tsx";
import { WeightLossSliceExplorer } from "./WeightLossSliceExplorer.tsx";
import { WeightsPanel } from "./WeightsPanel.tsx";

type LogisticWorkspaceProps = {
  state: LogisticRegressionLessonState;
  stage: LogisticRegressionStageDef;
  activeIndex: number;
  activeKind: LogisticRegressionStageKind;
  activePassed: boolean;
  activeResult: LogisticRegressionTestSummary | null;
  dockCollapsed: boolean;
  dockWidth: number;
  introOpen: boolean;
  saveGeneration: number;
  projectLoaded: boolean;
  submitting: boolean;
  hasNextStage: boolean;
  phoneCaption: string;
  phoneMode: string;
  phoneSms: PhoneSms[];
  stageFooter: JSX.Element;
  errorBanner: JSX.Element;
  hints: JSX.Element;
  redTeamTraining: TrainingSettings;
  bonusModel: TrainedModel | null;
  onSelectMessage: (id: string) => void;
  onUpdateDraft: (stageIndex: number, draft: LogisticRegressionDraft) => void;
  onSubmit: (stageIndex: number, draft: LogisticRegressionDraft) => Promise<void>;
  onNextStage: () => void;
  onCloseIntro: () => void;
  onReopenIntro: () => void;
  onSetDockCollapsed: (collapsed: boolean) => void;
  onResizeDown: (event: PointerEvent & { currentTarget: HTMLElement }) => void;
  onResizeMove: (event: PointerEvent & { currentTarget: HTMLElement }) => void;
  onResizeUp: () => void;
};

function bonusDraft(state: LogisticRegressionLessonState, index: number): DerivationDraft | null {
  if (index !== 5 && index !== 6 && index !== 7) return null;
  return derivationDraftOf(state, index);
}

export function LogisticWorkspace(props: LogisticWorkspaceProps) {
  return (
    <Show keyed when={props.saveGeneration + 1}>
      <main
        aria-label="逻辑回归实验区"
        class={`lr-workspace${props.activeKind === "bonus" ? " is-bonus" : ""}${
          props.dockCollapsed ? " is-stage-only" : ""
        }`}
        style={{ "--lr-dock-w": `${props.dockWidth}px` }}
      >
        <Show
          fallback={
            <>
              <div class="lr-stage-shell">
                <PhoneStage
                  caption={props.phoneCaption}
                  footer={props.stageFooter}
                  mode={props.phoneMode}
                  selectedId={
                    props.activeKind === "weights" ? draftOf(props.state, 2).selectedMsgId : null
                  }
                  sms={props.phoneSms}
                  onSelect={props.onSelectMessage}
                />
                <StageIntro
                  onStart={props.onCloseIntro}
                  open={props.introOpen}
                  passed={props.activePassed}
                  stage={props.stage}
                />
              </div>

              <aside class="lr-dock lab-dock">
                <header class="lr-dock-head">
                  <div class="lr-dock-title">
                    <p class="eyebrow">
                      第 {props.activeIndex} 关 · {props.stage.englishTitle}
                    </p>
                    <strong>{props.stage.title}</strong>
                  </div>
                  <div class="lr-dock-actions">
                    <button class="lr-dock-btn" onClick={props.onReopenIntro} type="button">
                      目标
                    </button>
                    <button
                      class="lr-dock-btn"
                      onClick={() => props.onSetDockCollapsed(true)}
                      type="button"
                    >
                      收起
                    </button>
                  </div>
                </header>
                <div class="lr-dock-scroll">
                  {props.errorBanner}
                  {props.hints}
                  <Show
                    when={props.projectLoaded}
                    fallback={<p class="lr-panel-note">正在载入…</p>}
                  >
                    <Switch>
                      <Match when={props.activeIndex === 1}>
                        <HackPanel
                          draft={draftOf(props.state, 1)}
                          hasNextStage={props.hasNextStage}
                          onChange={(draft) => props.onUpdateDraft(1, draft)}
                          onNextStage={props.onNextStage}
                          onSubmit={() => void props.onSubmit(1, draftOf(props.state, 1))}
                          passed={props.activePassed}
                          result={props.activeResult}
                          stage={props.stage}
                          submitting={props.submitting}
                        />
                      </Match>
                      <Match when={props.activeIndex === 2}>
                        <WeightsPanel
                          draft={draftOf(props.state, 2)}
                          hasNextStage={props.hasNextStage}
                          onChange={(draft) => props.onUpdateDraft(2, draft)}
                          onNextStage={props.onNextStage}
                          onSubmit={() => void props.onSubmit(2, draftOf(props.state, 2))}
                          passed={props.activePassed}
                          result={props.activeResult}
                          stage={props.stage}
                          submitting={props.submitting}
                        />
                      </Match>
                      <Match when={props.activeIndex === 3}>
                        <TrainPanel
                          draft={draftOf(props.state, 3)}
                          hasNextStage={props.hasNextStage}
                          onChange={(draft) => props.onUpdateDraft(3, draft)}
                          onNextStage={props.onNextStage}
                          onSubmit={() => void props.onSubmit(3, draftOf(props.state, 3))}
                          passed={props.activePassed}
                          result={props.activeResult}
                          stage={props.stage}
                          submitting={props.submitting}
                        />
                      </Match>
                      <Match when={props.activeIndex === 4}>
                        <RedTeamPanel
                          draft={draftOf(props.state, 4)}
                          hasNextStage={props.hasNextStage}
                          onChange={(draft) => props.onUpdateDraft(4, draft)}
                          onNextStage={props.onNextStage}
                          onSubmit={() => void props.onSubmit(4, draftOf(props.state, 4))}
                          passed={props.activePassed}
                          result={props.activeResult}
                          stage={props.stage}
                          submitting={props.submitting}
                          training={props.redTeamTraining}
                        />
                      </Match>
                    </Switch>
                  </Show>
                </div>
              </aside>

              <Hint
                aria-label="打开右侧面板"
                class="lr-dock-reopen lab-dock-reopen"
                content="打开右侧面板"
                onClick={() => props.onSetDockCollapsed(false)}
                type="button"
              >
                <Icon name="chevron-left" size={14} />
                <span>右栏</span>
              </Hint>
              <div
                aria-hidden="true"
                class="lr-resizer"
                onPointerDown={props.onResizeDown}
                onPointerMove={props.onResizeMove}
                onPointerUp={props.onResizeUp}
              />
            </>
          }
          when={props.activeKind === "bonus"}
        >
          <div class="lr-bonus-shell">
            <div class="lr-bonus-scroll">
              {props.errorBanner}
              <Show when={bonusDraft(props.state, props.activeIndex)}>
                {(draft) => (
                  <DerivationPanel
                    draft={draft()}
                    hasNextStage={props.hasNextStage}
                    onChange={(next) => props.onUpdateDraft(props.activeIndex, next)}
                    onNextStage={props.onNextStage}
                    onSubmit={() =>
                      void props.onSubmit(
                        props.activeIndex,
                        bonusDraft(props.state, props.activeIndex) ?? draft(),
                      )
                    }
                    passed={props.activePassed}
                    result={props.activeResult}
                    stage={props.stage}
                    submitting={props.submitting}
                  >
                    <Show when={props.bonusModel}>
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
                )}
              </Show>
            </div>
          </div>
        </Show>
      </main>
    </Show>
  );
}
