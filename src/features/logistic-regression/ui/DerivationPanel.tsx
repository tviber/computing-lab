import type { JSX } from "@solidjs/web";
import { createMemo, For, Show } from "solid-js";
import { Disclosure } from "../../../shared/ui/Disclosure.tsx";
import { MathFormula, MathText } from "../../../shared/ui/MathFormula.tsx";
import { SegmentedPicker } from "../../../shared/ui/SegmentedPicker.tsx";
import {
  CHAIN_TEX,
  DERIVATION_STEPS,
  evaluateDerivation,
  GRADIENT_TEX,
  likelihoodCard,
  type DerivationStep,
} from "../domain/derivation.ts";
import type { DerivationDraft, LogisticRegressionTestSummary } from "../domain/protocol.ts";
import type { LogisticRegressionStageDef } from "../domain/stages.ts";
import { JudgeVerdictCard } from "./JudgeVerdictCard.tsx";
import "./lrDerivation.css";

const Y_CASE_OPTIONS = [
  { value: "0", label: "y = 0（正常短信）" },
  { value: "1", label: "y = 1（垃圾短信）" },
] as const;

function LikelihoodBoard(props: {
  draft: DerivationDraft;
  onChange: (draft: DerivationDraft) => void;
}) {
  const card = createMemo(() => likelihoodCard(props.draft));

  return (
    <div class="lr-derive-likelihood">
      <div class="lr-derive-likelihood-control">
        <span class="lr-derive-likelihood-label">y 的取值</span>
        <SegmentedPicker
          label="y 的取值"
          onChange={(next) => props.onChange({ ...props.draft, yCase: next === "1" ? 1 : 0 })}
          options={Y_CASE_OPTIONS}
          value={props.draft.yCase === 1 ? "1" : "0"}
        />
      </div>
      <div class="lr-derive-likelihood-board">
        <MathFormula display>{card().tex}</MathFormula>
        <p class="lr-derive-likelihood-caption">{card().caption}</p>
      </div>
    </div>
  );
}

function DerivationStepCard(props: {
  step: DerivationStep;
  draft: DerivationDraft;
  car?: boolean;
  extra?: JSX.Element;
  onChange: (draft: DerivationDraft) => void;
}) {
  const selected = (optionId: string) => props.draft[props.step.id] === optionId;

  const pick = (optionId: string) => {
    props.onChange({ ...props.draft, [props.step.id]: optionId } as DerivationDraft);
  };

  return (
    <fieldset class={props.car ? "lr-derive-step lr-derive-car" : "lr-derive-step"}>
      <legend class="lr-derive-step-legend">
        <span class="eyebrow">{props.step.eyebrow}</span>
      </legend>
      <p class="lr-derive-question">
        <MathText>{props.step.question}</MathText>
      </p>
      {props.extra}
      <div class="lr-derive-options">
        <For each={props.step.options}>
          {(option) => (
            <button
              aria-pressed={selected(option.id) ? "true" : "false"}
              class={
                selected(option.id) ? "lr-derive-card lr-derive-card-selected" : "lr-derive-card"
              }
              onClick={() => pick(option.id)}
              type="button"
            >
              <span class="lr-derive-card-formula">
                <MathFormula display>{option.tex}</MathFormula>
              </span>
              <Show when={selected(option.id) ? option.note : undefined}>
                {(note) => <span class="lr-derive-card-note">{note()}</span>}
              </Show>
            </button>
          )}
        </For>
      </div>
      <Disclosure class="lr-derive-cheat" summary="小抄">
        <p class="lr-derive-cheat-body">
          <MathText>{props.step.cheat}</MathText>
        </p>
      </Disclosure>
    </fieldset>
  );
}

export function DerivationPanel(props: {
  stage: LogisticRegressionStageDef;
  draft: DerivationDraft;
  passed: boolean;
  result: LogisticRegressionTestSummary | null;
  submitting: boolean;
  hasNextStage: boolean;
  onChange: (draft: DerivationDraft) => void;
  onSubmit: () => void;
  onNextStage: () => void;
  children?: JSX.Element;
}) {
  const evaluation = createMemo(() => evaluateDerivation(props.draft));
  const solvedSteps = () => evaluation().solvedSteps;
  const allSolved = () => solvedSteps() === DERIVATION_STEPS.length;

  const halfAId = `lr-derive-${props.stage.index}-half-a`;
  const halfBId = `lr-derive-${props.stage.index}-half-b`;
  const finishId = `lr-derive-${props.stage.index}-finish`;

  return (
    <div class="lr-derive">
      <header class="lr-derive-head">
        <div>
          <p class="eyebrow">选做 Bonus · 公式消消乐</p>
          <h2 class="lr-derive-title">{props.stage.title}</h2>
        </div>
        <p aria-live="polite" class="lr-derive-count" role="status">
          已选对 <strong>{solvedSteps()}</strong> / {DERIVATION_STEPS.length} 节
        </p>
      </header>

      <section aria-labelledby={halfAId} class="lr-panel-section lr-derive-block">
        <h3 class="lr-panel-heading" id={halfAId}>
          上半场 · 最大似然 → 交叉熵
        </h3>
        <p class="lr-panel-note">
          先别管公式多漂亮，只问一句：哪种写法能一个式子同时说清「y=1 看 p，y=0 看 1-p」？
        </p>
        <For each={DERIVATION_STEPS.slice(0, 3)}>
          {(step) => (
            <DerivationStepCard
              draft={props.draft}
              extra={
                step.id === "likelihood" ? (
                  <LikelihoodBoard draft={props.draft} onChange={props.onChange} />
                ) : undefined
              }
              onChange={props.onChange}
              step={step}
            />
          )}
        </For>
      </section>

      <section aria-labelledby={halfBId} class="lr-panel-section lr-derive-block">
        <h3 class="lr-panel-heading" id={halfBId}>
          下半场 · 链式法则三节车厢
        </h3>
        <p class="lr-panel-note">
          三个小导数串起来，像三节车厢一节扣一节。先把整条链子看明白，再一节一节选。
        </p>
        <div class="lr-derive-chain">
          <p class="lr-derive-chain-caption">三节车厢拼在一起</p>
          <MathFormula display>{CHAIN_TEX}</MathFormula>
        </div>
        <div class="lr-derive-cars">
          <For each={DERIVATION_STEPS.slice(3)}>
            {(step) => (
              <DerivationStepCard car draft={props.draft} onChange={props.onChange} step={step} />
            )}
          </For>
        </div>
      </section>

      <section aria-labelledby={finishId} class="lr-panel-section lr-derive-block">
        <h3 class="lr-panel-heading" id={finishId}>
          最后一步 · 约分抵消
        </h3>
        <p class="lr-panel-note">
          第二节车厢留下 p(1-p)，第一节车厢的分母也有一份。点一下，把它们一起划掉。
        </p>
        <div class="lr-derive-finish-actions">
          <button
            class="button button-primary lr-derive-cancel"
            disabled={props.draft.cancelled || !allSolved()}
            onClick={() => props.onChange({ ...props.draft, cancelled: true })}
            type="button"
          >
            {props.draft.cancelled ? "已约分 ✓" : "⚡ 约分抵消"}
          </button>
          <Show when={!allSolved()}>
            <p class="lr-derive-wait">先把六节拼齐，再约分</p>
          </Show>
        </div>
        <Show when={props.draft.cancelled}>
          <div class="lr-derive-cancel-panel">
            <div class="lr-derive-cancel-math">
              <MathFormula display>{GRADIENT_TEX}</MathFormula>
            </div>
            <div class="lr-derive-cancel-copy">
              <p>
                <MathText>{String.raw`两个 $p(1-p)$ 一起划掉，只剩 $(p-y)x_j$`}</MathText>
              </p>
              <code class="lr-derive-code">w[j] -= eta * (p - y) * x[j]</code>
            </div>
          </div>
        </Show>
      </section>

      <div class="lr-submit-row">
        <button
          class="button button-primary"
          disabled={props.submitting}
          onClick={() => props.onSubmit()}
          type="button"
        >
          {props.submitting ? "判题中…" : `提交第 ${props.stage.index} 关判定`}
        </button>
      </div>

      <JudgeVerdictCard
        hasNextStage={props.hasNextStage}
        onNextStage={props.onNextStage}
        passed={props.passed}
        summary={props.result}
      />

      {props.children}
    </div>
  );
}
