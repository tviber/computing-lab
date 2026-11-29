import { Button } from "@ui-sdk/solid/button";
import { createMemo, For } from "solid-js";
import { MathFormula, MathText } from "../../../shared/ui/MathFormula";
import { LabeledSlider } from "../../../shared/ui/LabeledSlider";
import { evaluateManualWeights, sigmoid } from "../domain/logisticRegression.ts";
import type { LogisticRegressionTestSummary, WeightsDraft } from "../domain/protocol.ts";
import { DEFENDER_MESSAGES, DEFENDER_WORDS } from "../domain/smsDefense.ts";
import type { LogisticRegressionStageDef } from "../domain/stages.ts";
import { inspectMessageWithModel } from "../domain/tokenizer.ts";
import { JudgeVerdictCard } from "./JudgeVerdictCard.tsx";
import { MessageProbeCard } from "./MessageProbeCard.tsx";

export function WeightsPanel(props: {
  stage: LogisticRegressionStageDef;
  draft: WeightsDraft;
  passed: boolean;
  result: LogisticRegressionTestSummary | null;
  submitting: boolean;
  hasNextStage: boolean;
  onChange: (draft: WeightsDraft) => void;
  onSubmit: () => void;
  onNextStage: () => void;
}) {
  const selectedMessage = createMemo(
    () =>
      DEFENDER_MESSAGES.find((message) => message.id === props.draft.selectedMsgId) ??
      DEFENDER_MESSAGES[0],
  );

  const probe = createMemo(() => {
    const entries = Object.entries(props.draft.weights);
    return inspectMessageWithModel(
      selectedMessage().text,
      new Map(entries),
      props.draft.bias,
      new Set(entries.map(([word]) => word)),
      0.5,
    );
  });

  const scoreboard = createMemo(() =>
    evaluateManualWeights(props.draft.weights, props.draft.bias, DEFENDER_MESSAGES, 0.5),
  );

  const emptyProbability = createMemo(() => sigmoid(props.draft.bias));

  const setWeight = (word: string, value: number) => {
    props.onChange({
      ...props.draft,
      weights: { ...props.draft.weights, [word]: Number(value.toFixed(2)) },
    });
  };

  return (
    <div class="lr-weights-panel">
      <section class="lr-panel-section">
        <h3 class="lr-panel-heading">先定一个起点</h3>
        <p class="lr-panel-note">
          偏置 <MathFormula>{String.raw`b`}</MathFormula> 是「一个认识的词都没有」时的起始分数。
          把它调到负数，新词短信才不会被默认当成垃圾。
        </p>
        <LabeledSlider
          label={
            <>
              偏置 <MathFormula>{String.raw`b`}</MathFormula>
            </>
          }
          max={3}
          min={-3}
          onChange={(next) => props.onChange({ ...props.draft, bias: Number(next.toFixed(2)) })}
          step={0.1}
          value={props.draft.bias}
          valueText={props.draft.bias.toFixed(1)}
        >
          <p class="lr-panel-note">
            一条全是新词的短信，垃圾概率是 <strong>{(emptyProbability() * 100).toFixed(1)}%</strong>
            {emptyProbability() < 0.5 ? "：会进收件箱。" : "：会被当成垃圾。"}
          </p>
        </LabeledSlider>
      </section>

      <section class="lr-panel-section">
        <div class="lr-panel-heading-row">
          <h3 class="lr-panel-heading">词权滑杆</h3>
          <span class="lr-live-chip" role="status">
            分对 {scoreboard().correctCount} / {DEFENDER_MESSAGES.length}
          </span>
        </div>
        <p class="lr-panel-note">
          正值把短信往垃圾箱拽，负值往收件箱拽。点左边任意一条短信，看它的词块怎么拔河。
        </p>
        <div class="lr-weight-grid">
          <For each={DEFENDER_WORDS}>
            {(word) => (
              <LabeledSlider
                class="lr-weight-slider"
                label={<span class="lr-weight-word">{word}</span>}
                max={4}
                min={-4}
                onChange={(next) => setWeight(word, next)}
                step={0.2}
                value={props.draft.weights[word] ?? 0}
                valueText={(props.draft.weights[word] ?? 0).toFixed(1)}
              />
            )}
          </For>
        </div>
      </section>

      <section class="lr-panel-section">
        <h3 class="lr-panel-heading">这条短信怎么算出来的</h3>
        <MessageProbeCard inspection={probe()} title="当前选中的短信拆解" />
      </section>

      <section class="lr-panel-section">
        <h3 class="lr-panel-heading">六条短信的账本</h3>
        <ul aria-label="六条短信的分类账本" class="lr-ledger">
          <For each={scoreboard().items}>
            {(item) => {
              const message = DEFENDER_MESSAGES.find((entry) => entry.id === item.id);
              return (
                <li class={item.correct ? "is-ok" : "is-bad"}>
                  <span class="lr-ledger-tag">{message?.tag}</span>
                  <span class="lr-ledger-text">{message?.text}</span>
                  <span class="lr-ledger-prob">
                    {(item.probability * 100).toFixed(1)}%
                    {item.correct ? " ✓" : item.pred === 1 ? " 误拦" : " 漏掉"}
                  </span>
                </li>
              );
            }}
          </For>
        </ul>
      </section>

      <div class="lr-submit-row">
        <Button
          class="button button-primary"
          disabled={props.submitting}
          onClick={() => props.onSubmit()}
          type="button"
        >
          {props.submitting ? "判题中…" : `提交第 ${props.stage.index} 关判定`}
        </Button>
        <p class="lr-panel-note">
          <MathText>{props.stage.judgeNote}</MathText>
        </p>
      </div>

      <JudgeVerdictCard
        hasNextStage={props.hasNextStage}
        onNextStage={props.onNextStage}
        passed={props.passed}
        summary={props.result}
      />
    </div>
  );
}
