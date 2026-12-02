import type { JSX } from "@solidjs/web";
import { Button } from "@ui-sdk/solid/button";
import { createMemo, For, Show } from "solid-js";
import { StageTask } from "../../../shared/lab/StageTask.tsx";
import { Disclosure } from "../../../shared/ui/Disclosure.tsx";
import { Icon } from "../../../shared/ui/Icon.tsx";
import { MathFormula, MathText } from "../../../shared/ui/MathFormula.tsx";
import { QuizChoiceGroup, QuizProgress } from "../../../shared/ui/QuizChoice.tsx";
import { SegmentedPicker } from "../../../shared/ui/SegmentedPicker.tsx";
import {
  BCE_TEX,
  CHAIN_TEX,
  DERIVATION_STAGE_STEPS,
  DERIVATIVE_RULES,
  evaluateDerivationStage,
  GRADIENT_CODE,
  GRADIENT_TEX,
  LIKELIHOOD_CASES_TEX,
  likelihoodBranch,
  type DerivationStageIndex,
  type DerivationStep,
} from "../domain/derivation.ts";
import type {
  DerivationDraft,
  LikelihoodDraft,
  LogisticRegressionTestSummary,
} from "../domain/protocol.ts";
import type { LogisticRegressionStageDef } from "../domain/stages.ts";
import { JudgeVerdictCard } from "./JudgeVerdictCard.tsx";
import "./lrDerivation.css";

const Y_CASE_OPTIONS = [
  { value: "0", label: "$y=0$（正常短信）" },
  { value: "1", label: "$y=1$（垃圾短信）" },
] as const;

const LIKELIHOOD_FINAL_TEX = String.raw`L(\theta)=\prod_{i=1}^{n}p_i^{y_i}(1-p_i)^{1-y_i}`;

type Rule = {
  id: string;
  label: string;
  tex: string;
  note: string;
};

const LOG_RULES: readonly Rule[] = [
  {
    id: "product",
    label: "乘法变加法",
    tex: String.raw`\ln(ab)=\ln a+\ln b`,
    note: "连乘里每个因子各取一次 $\\ln$，就能把乘号拆成加号。",
  },
  {
    id: "power",
    label: "指数搬下来",
    tex: String.raw`\ln(a^b)=b\ln a`,
    note: "猜对概率里的指数 $y$ 和 $1-y$ 会搬到 $\\ln$ 前面。",
  },
  {
    id: "monotonic",
    label: "位置不变",
    tex: String.raw`\ln\text{ 是单调递增函数}`,
    note: "两边同时取 $\\ln$ 不会改变最大值出现在哪里，所以可以放心这样做。",
  },
];

function stageOrdinal(stageIndex: DerivationStageIndex): number {
  return stageIndex - 4;
}

function draftValue(draft: DerivationDraft, step: DerivationStep): string | null {
  const value = (draft as unknown as Record<string, unknown>)[step.id];
  return typeof value === "string" ? value : null;
}

function LikelihoodReasoning(props: {
  draft: LikelihoodDraft;
  onChange: (draft: LikelihoodDraft) => void;
}) {
  const branch = createMemo(() => likelihoodBranch(props.draft));

  return (
    <section aria-labelledby="lr-bonus-reasoning-title" class="lr-bonus-reasoning">
      <header class="lr-bonus-reasoning-head">
        <div>
          <p class="eyebrow">推理过程 · 先分情况</p>
          <h3 id="lr-bonus-reasoning-title">标签只有两种，猜对概率先写成两段</h3>
          <p>
            <MathText>{"模型只给出 $p$；真实标签 $y$ 负责从两条分支里选一条。"}</MathText>
          </p>
        </div>
        <span class="lr-bonus-reasoning-tag">先分后合</span>
      </header>

      <div class="lr-bonus-reasoning-body">
        <div class="lr-bonus-reasoning-sheet">
          <span class="eyebrow">分段函数</span>
          <MathFormula display>{LIKELIHOOD_CASES_TEX}</MathFormula>
          <div aria-label="真实标签对应的猜对概率" class="lr-bonus-case-branches">
            <span data-active={props.draft.yCase === 1 ? "true" : undefined}>
              <MathText>{String.raw`$y=1\to p$`}</MathText>
            </span>
            <span data-active={props.draft.yCase === 0 ? "true" : undefined}>
              <MathText>{String.raw`$y=0\to 1-p$`}</MathText>
            </span>
          </div>
        </div>

        <div class="lr-bonus-reasoning-side">
          <div class="lr-bonus-demo-control">
            <span class="lr-bonus-demo-label">代入真实标签，只保留一条分支</span>
            <SegmentedPicker
              label="真实标签"
              onChange={(next) => props.onChange({ ...props.draft, yCase: next === "1" ? 1 : 0 })}
              options={Y_CASE_OPTIONS.map((option) => ({
                ...option,
                label: <MathText>{option.label}</MathText>,
              }))}
              value={props.draft.yCase === 1 ? "1" : "0"}
            />
          </div>
          <div aria-live="polite" class="lr-bonus-branch-board">
            <div class="lr-bonus-branch-head">
              <span class="eyebrow">当前分支</span>
              <span>猜对概率</span>
            </div>
            <MathFormula display>{branch().tex}</MathFormula>
            <p>
              <MathText>{branch().caption}</MathText>
            </p>
          </div>
        </div>
      </div>

      <p class="lr-bonus-reasoning-next">
        <strong>下一步</strong>
        想一想：怎样让指数充当开关，把这两段合成一个式子？
      </p>
    </section>
  );
}

function RuleBook(props: { rules: readonly Rule[]; class?: string; numbered?: boolean }) {
  return (
    <div class={`lr-bonus-rule-grid${props.class ? ` ${props.class}` : ""}`}>
      <For each={props.rules}>
        {(rule, index) => (
          <div class="lr-bonus-rule">
            <div class="lr-bonus-rule-head">
              <span class="eyebrow">{rule.label}</span>
              <Show when={props.numbered}>
                <span aria-hidden="true" class="lr-bonus-rule-index">
                  {String(index() + 1).padStart(2, "0")}
                </span>
              </Show>
            </div>
            <MathFormula display>{rule.tex}</MathFormula>
            <p>
              <MathText>{rule.note}</MathText>
            </p>
          </div>
        )}
      </For>
    </div>
  );
}

function ActiveStepCard(props: {
  step: DerivationStep;
  stepNumber: number;
  total: number;
  value: string | null;
  onSelect: (value: string) => void;
}) {
  const wrong = () => props.value !== null && props.value !== props.step.correct;

  return (
    <section class="lr-bonus-step" aria-labelledby={`lr-bonus-question-${props.step.id}`}>
      <div class="lr-bonus-step-head">
        <span aria-hidden="true" class="lr-bonus-step-number">
          {String(props.stepNumber).padStart(2, "0")}
        </span>
        <div>
          <p class="eyebrow">
            第 {props.stepNumber} / {props.total} 题
          </p>
          <h3 class="lr-bonus-question" id={`lr-bonus-question-${props.step.id}`}>
            <MathText>{props.step.question}</MathText>
          </h3>
        </div>
      </div>

      <Show when={props.step.given}>
        {(given) => (
          <aside aria-label={given().label} class="lr-bonus-given">
            <div class="lr-bonus-given-head">
              <span class="eyebrow">{given().label}</span>
              <span>题目条件</span>
            </div>
            <MathFormula display>{given().tex}</MathFormula>
            <p>
              <MathText>{given().note}</MathText>
            </p>
          </aside>
        )}
      </Show>

      <QuizChoiceGroup
        label={props.step.eyebrow}
        onSelect={props.onSelect}
        options={props.step.options.map((option) => ({
          value: option.id,
          label: <MathFormula display>{option.tex}</MathFormula>,
          note: option.note ? <MathText>{option.note}</MathText> : undefined,
        }))}
        prompt={<span class="lr-bonus-pick">选一张能接上这一层的卡</span>}
        value={props.value}
      />

      <Show when={wrong()}>
        <p class="lr-bonus-feedback is-warn" role="status">
          这张卡还接不上。读一遍卡片下面的解释，再看一眼提示。
        </p>
      </Show>

      <Disclosure class="lr-bonus-cheat" summary="卡住了？展开提示">
        <p class="lr-bonus-cheat-body">
          <MathText>{props.step.cheat}</MathText>
        </p>
      </Disclosure>
    </section>
  );
}

function DerivativeReference() {
  return (
    <Disclosure
      class="lr-bonus-rules-disclosure lr-bonus-reference"
      summary={
        <span class="lr-bonus-reference-summary">
          <span class="lr-bonus-reference-label">速查</span>
          <span>求导规则 + 链式法则</span>
        </span>
      }
    >
      <div class="lr-bonus-reference-body">
        <div class="lr-bonus-reference-head">
          <div>
            <p class="eyebrow">链式法则</p>
            <h3>三层变化，串起来相乘</h3>
          </div>
          <p>先分别求每一层的局部导数，再把它们乘在一起。</p>
        </div>
        <div class="lr-bonus-reference-formula">
          <MathFormula display>{CHAIN_TEX}</MathFormula>
        </div>
        <aside class="lr-bonus-partial">
          <span aria-hidden="true" class="lr-bonus-partial-glyph">
            ∂
          </span>
          <div class="lr-bonus-partial-copy">
            <p class="lr-bonus-partial-title">偏导记号 ∂ 读作 partial</p>
            <p>
              它只表示“对当前变量求导”，其余变量暂时看作常数。
              <strong>加减、数乘、乘积、商和链式法则等运算规则，与普通求导完全一样。</strong>
            </p>
          </div>
        </aside>
        <RuleBook class="is-reference" numbered rules={DERIVATIVE_RULES} />
      </div>
    </Disclosure>
  );
}

function SolvedSteps(props: { steps: readonly DerivationStep[]; draft: DerivationDraft }) {
  const solved = () => props.steps.filter((step) => draftValue(props.draft, step) === step.correct);

  return (
    <Show when={solved().length > 0}>
      <ol class="lr-bonus-solved" aria-label="已经接上的步骤">
        <For each={solved()}>
          {(step) => {
            const selected = draftValue(props.draft, step);
            const choice = step.options.find((option) => option.id === selected);
            return (
              <li class="lr-bonus-solved-item">
                <span aria-hidden="true" class="lr-bonus-solved-mark">
                  <Icon name="check" size={12} />
                </span>
                <div class="lr-bonus-solved-copy">
                  <span>{step.eyebrow}</span>
                  <Show when={choice}>{(option) => <MathFormula>{option().tex}</MathFormula>}</Show>
                </div>
              </li>
            );
          }}
        </For>
      </ol>
    </Show>
  );
}

function ChainRail(props: {
  draft: DerivationDraft;
  steps: readonly DerivationStep[];
  cancellationReady: boolean;
  cancelled: boolean;
}) {
  const cars = [
    { id: "eye", label: "① 损失 → 概率" },
    { id: "sigmoid", label: "② 概率 → 分数" },
    { id: "zj", label: "③ 分数 → 权重" },
  ] as const;

  return (
    <div class="lr-bonus-chain">
      <div class="lr-bonus-chain-head">
        <p class="eyebrow">三个步骤</p>
        <p>每选对一个步骤，下一道题才会出现。</p>
      </div>
      <div class="lr-bonus-chain-rail">
        <For each={cars}>
          {(car, index) => {
            const step = () => props.steps.find((candidate) => candidate.id === car.id);
            const done = () => {
              const current = step();
              return current !== undefined && draftValue(props.draft, current) === current.correct;
            };
            return (
              <>
                <div class={`lr-bonus-chain-car${done() ? " is-done" : ""}`}>
                  <span class="lr-bonus-chain-mark">
                    {done() ? <Icon name="check" size={12} /> : index() + 1}
                  </span>
                  <span>{car.label}</span>
                </div>
                <Show when={index() < cars.length - 1}>
                  <span aria-hidden="true" class="lr-bonus-chain-join">
                    ×
                  </span>
                </Show>
              </>
            );
          }}
        </For>
      </div>
      <Show when={props.cancellationReady}>
        <div class="lr-bonus-chain-formula" aria-live="polite">
          <p class="eyebrow">三个步骤接成一条链</p>
          <MathFormula display>{CHAIN_TEX}</MathFormula>
          <Show when={!props.cancelled}>
            <p>
              <MathText>{"分子和分母里现在各藏着一个 $p(1-p)$。找到它们，再约分。"}</MathText>
            </p>
          </Show>
        </div>
      </Show>
    </div>
  );
}

function CompletionBoard(props: { stageIndex: DerivationStageIndex; passed: boolean }) {
  return (
    <section class="lr-bonus-complete" aria-live="polite">
      <div class="lr-bonus-complete-head">
        <span aria-hidden="true" class="lr-bonus-complete-mark">
          <Icon name="check" size={16} />
        </span>
        <div>
          <p class="eyebrow">{props.passed ? "本关已通过" : "公式拼好了"}</p>
          <h3>
            {props.stageIndex === 5
              ? "似然已经搭好"
              : props.stageIndex === 6
                ? "交叉熵已经出现"
                : "梯度公式已经化简"}
          </h3>
        </div>
      </div>
      <div class="lr-bonus-complete-math">
        <MathFormula display>
          {props.stageIndex === 5
            ? LIKELIHOOD_FINAL_TEX
            : props.stageIndex === 6
              ? BCE_TEX
              : GRADIENT_TEX}
        </MathFormula>
      </div>
      <Show when={props.stageIndex === 7}>
        <code class="lr-bonus-code">{GRADIENT_CODE}</code>
      </Show>
      <p>
        {props.stageIndex === 5
          ? "下一关会处理这条连乘：短信一多，它会小到电脑存不下。"
          : props.stageIndex === 6
            ? "下一关把损失拆成三个求导步骤，看看它怎样对权重求导。"
            : "推导闭环了：最大化似然 → BCE 损失 → 链式法则 → 训练代码里的那一行更新。"}
      </p>
    </section>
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
  const stageIndex = () => props.stage.index as DerivationStageIndex;
  const steps = () => DERIVATION_STAGE_STEPS[stageIndex()];
  const evaluation = createMemo(() => evaluateDerivationStage(stageIndex(), props.draft));
  const solvedStepList = () =>
    steps().filter((step) => draftValue(props.draft, step) === step.correct);
  const allStepsSolved = () => solvedStepList().length === steps().length;
  const activeStep = () => steps().find((step) => draftValue(props.draft, step) !== step.correct);
  const chainDraft = () => props.draft as unknown as { cancelled?: boolean };
  const canceled = () => stageIndex() === 7 && chainDraft().cancelled === true;
  const stageComplete = () => {
    if (stageIndex() === 7) return allStepsSolved() && canceled();
    return allStepsSolved();
  };
  const submitDisabled = () => props.submitting || !stageComplete();
  const updateStep = (step: DerivationStep, value: string) => {
    props.onChange({ ...props.draft, [step.id]: value } as DerivationDraft);
  };

  return (
    <div class="lr-derive">
      <header class="lr-bonus-head">
        <div class="lr-bonus-head-copy">
          <p class="eyebrow">选做挑战 · 第 {stageOrdinal(stageIndex())} / 3 关</p>
          <h2>{props.stage.title}</h2>
          <p class="lr-bonus-lede">
            <MathText>{props.stage.kicker}</MathText>
          </p>
        </div>
        <QuizProgress
          class="lr-bonus-progress"
          label="本关推导"
          solved={evaluation().score}
          total={evaluation().total}
        />
      </header>

      <StageTask title="这一关的任务">
        <MathText>{props.stage.task}</MathText>
      </StageTask>

      <Show when={stageIndex() === 7}>
        <DerivativeReference />
      </Show>

      <Show when={stageIndex() === 5}>
        <LikelihoodReasoning
          draft={props.draft as LikelihoodDraft}
          onChange={(next) => props.onChange(next)}
        />
      </Show>

      <Show when={stageIndex() === 7}>
        <ChainRail
          cancellationReady={allStepsSolved()}
          cancelled={canceled()}
          draft={props.draft}
          steps={steps()}
        />
      </Show>

      <SolvedSteps draft={props.draft} steps={steps()} />

      <Show when={activeStep()}>
        {(step) => (
          <ActiveStepCard
            onSelect={(value) => updateStep(step(), value)}
            step={step()}
            stepNumber={solvedStepList().length + 1}
            total={steps().length}
            value={draftValue(props.draft, step())}
          />
        )}
      </Show>

      <Show when={stageIndex() === 6 && !allStepsSolved()}>
        <Disclosure class="lr-bonus-rules-disclosure" defaultOpen summary="本关只用三条对数规则">
          <RuleBook rules={LOG_RULES} />
        </Disclosure>
      </Show>

      <Show when={stageIndex() === 7 && allStepsSolved() && !canceled()}>
        <section class="lr-bonus-cancel-section" aria-labelledby="lr-bonus-cancel-heading">
          <div>
            <p class="eyebrow">最后一下</p>
            <h3 id="lr-bonus-cancel-heading">
              <MathText>{"两个 $p(1-p)$ 可以一起划掉"}</MathText>
            </h3>
            <p>看上面的整条链，点一下让分子和分母的同一对因子同时消失。</p>
          </div>
          <Button
            class="button button-primary lr-bonus-cancel"
            onClick={() => props.onChange({ ...props.draft, cancelled: true } as DerivationDraft)}
            type="button"
          >
            ⚡ 约分抵消
          </Button>
        </section>
      </Show>

      <Show when={stageComplete()}>
        <CompletionBoard passed={props.passed} stageIndex={stageIndex()} />
      </Show>

      <div class="lr-submit-row">
        <Button
          class="button button-primary"
          disabled={submitDisabled()}
          onClick={() => props.onSubmit()}
          type="button"
        >
          {props.submitting ? "判题中…" : `提交第 ${props.stage.index} 关判定`}
        </Button>
        <p class="lr-panel-note">
          {stageComplete()
            ? "可以提交，看看判题怎么复盘这一步。"
            : stageIndex() === 7
              ? "先把三个步骤连接好，再点击约分，提交按钮才会亮。"
              : "把本关的卡片都接对，提交按钮才会亮。"}
        </p>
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
