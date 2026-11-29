import { Button } from "@ui-sdk/solid/button";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import { createEffect, createMemo, createSignal, For, Show, untrack } from "solid-js";
import { Icon } from "../../../shared/ui/Icon";
import { LabeledSlider } from "../../../shared/ui/LabeledSlider";
import { MathFormula, MathText } from "../../../shared/ui/MathFormula";
import { SegmentedPicker } from "../../../shared/ui/SegmentedPicker";
import {
  binaryLogLoss,
  BLIND_GUESS_LOSS,
  clamp,
  classifyEtaRegime,
  EPS,
  MAX_SAMPLE_SIZE,
  trainLogisticRegression,
} from "../domain/logisticRegression.ts";
import type { LogisticRegressionTestSummary, TrainDraft } from "../domain/protocol.ts";
import {
  TRAIN_MAX_TRAIN_LOSS,
  TRAIN_MAX_VAL_LOSS,
  type LogisticRegressionStageDef,
} from "../domain/stages.ts";
import { ExperimentComparison } from "./ExperimentComparison.tsx";
import { JudgeVerdictCard } from "./JudgeVerdictCard.tsx";
import { LossChartSvg } from "./LossChartSvg.tsx";
import { WeightSpectrum } from "./WeightSpectrum.tsx";

const ETA_PRESETS = [
  { label: "太小 $\\eta=0.002$", eta: 0.002, epochs: 12 },
  { label: "适中 $\\eta=0.1$", eta: 0.1, epochs: 12 },
  { label: "偏大 $\\eta=0.8$", eta: 0.8, epochs: 12 },
  { label: "太大 $\\eta=5.0$", eta: 5.0, epochs: 12 },
] as const;

const SPOTLIGHT_VAL_IDS = [34, 81, 4] as const;

export function TrainPanel(props: {
  stage: LogisticRegressionStageDef;
  draft: TrainDraft;
  passed: boolean;
  result: LogisticRegressionTestSummary | null;
  submitting: boolean;
  hasNextStage: boolean;
  onChange: (draft: TrainDraft) => void;
  onSubmit: () => void;
  onNextStage: () => void;
  onBonusStage: () => void;
}) {
  const [settledParams, setSettledParams] = createSignal(
    untrack(() => ({
      eta: props.draft.eta,
      epochs: props.draft.epochs,
      showBgd: props.draft.showBgd,
    })),
  );

  const paramKey = createMemo(
    () => `${props.draft.eta}\0${props.draft.epochs}\0${props.draft.showBgd ? 1 : 0}`,
  );
  let initialSync = true;
  createEffect(paramKey, () => {
    const next = untrack(() => ({
      eta: props.draft.eta,
      epochs: props.draft.epochs,
      showBgd: props.draft.showBgd,
    }));
    if (initialSync) {
      initialSync = false;
      return;
    }
    const timer = setTimeout(() => setSettledParams(next), 0);
    return () => clearTimeout(timer);
  });

  const isStale = createMemo(() => {
    const settled = settledParams();
    return (
      settled.eta !== props.draft.eta ||
      settled.epochs !== props.draft.epochs ||
      settled.showBgd !== props.draft.showBgd
    );
  });

  const run = createMemo(() => {
    const settled = settledParams();
    return trainLogisticRegression({
      trainCount: MAX_SAMPLE_SIZE,
      eta: settled.eta,
      epochs: settled.epochs,
      threshold: 0.5,
      includeTrace: true,
      includeBgd: settled.showBgd,
    });
  });

  const inspectIdx = createMemo(() =>
    Math.max(0, Math.min(run().epochsHistory.length - 1, props.draft.inspectEpoch)),
  );
  const finalEpoch = createMemo(() => run().epochsHistory[run().epochsHistory.length - 1]);
  const epoch0 = createMemo(() => run().epochsHistory[0]);
  const regime = createMemo(() => classifyEtaRegime(props.draft.eta));

  const stats = createMemo(() => {
    const currentRun = run();
    const first = epoch0();
    const last = finalEpoch();
    const epoch0Correct = first ? first.valMetrics.tp + first.valMetrics.tn : 0;
    const valTotal = last.valMetrics.total;
    const epoch0Acc = valTotal > 0 ? epoch0Correct / valTotal : 0;
    const majorityCorrect = Math.round(currentRun.baselineAcc * valTotal);
    const priorSpamRate = clamp(currentRun.trainSpamRate, EPS, 1 - EPS);
    const priorBceLoss =
      valTotal > 0
        ? currentRun.valPredictions.reduce(
            (sum, item) => sum + binaryLogLoss(item.label, priorSpamRate),
            0,
          ) / valTotal
        : BLIND_GUESS_LOSS;
    return {
      epoch0Correct,
      valTotal,
      epoch0Acc,
      majorityCorrect,
      priorBceLoss,
      finalCorrect: last.valMetrics.tp + last.valMetrics.tn,
      beatsAccBaseline: last.valMetrics.accuracy > currentRun.baselineAcc,
      beatsBceBaseline: last.valLoss < priorBceLoss,
    };
  });

  const spotlightMsgs = createMemo(() =>
    SPOTLIGHT_VAL_IDS.map((id) => run().valPredictions.find((item) => item.id === id)).filter(
      (item): item is NonNullable<typeof item> => item !== undefined,
    ),
  );

  const logSliderVal = () => Math.log10(Math.max(0.001, Math.min(4.0, props.draft.eta)));

  return (
    <div class="lr-train-panel">
      <section class="lr-panel-section">
        <div class="lr-panel-heading-row">
          <h3 class="lr-panel-heading">
            用 {MAX_SAMPLE_SIZE.toLocaleString("en-US")} 条短信训练（词表 {run().vocabSize} 个词）
          </h3>
          <span class={`lr-live-chip is-regime-${regime().id}`}>
            {isStale() ? "正在重新计算…" : regime().label}
          </span>
        </div>
        <p class="lr-panel-note">
          每读一条短信就调一次权重。学习率决定步子多大，轮数决定要读几遍。
        </p>

        <SegmentedPicker
          class="lr-preset-row"
          itemClass="lr-chip-btn"
          label="学习率预设"
          onChange={(value) => {
            const preset = ETA_PRESETS.find((candidate) => String(candidate.eta) === value);
            if (!preset) return;
            props.onChange({
              ...props.draft,
              eta: preset.eta,
              epochs: preset.epochs,
              inspectEpoch: preset.epochs,
            });
          }}
          options={ETA_PRESETS.map((preset) => ({
            value: String(preset.eta),
            label: <MathText>{preset.label}</MathText>,
          }))}
          value={
            ETA_PRESETS.find(
              (preset) => Math.abs(props.draft.eta - preset.eta) < 0.0005,
            )?.eta.toString() ?? ""
          }
        />

        <div class="lr-controls-grid">
          <LabeledSlider
            label={
              <>
                学习率 <MathFormula>{String.raw`\eta`}</MathFormula>
              </>
            }
            max={0.699}
            min={-3}
            onChange={(next) =>
              props.onChange({
                ...props.draft,
                eta: Number((10 ** Number(next)).toFixed(4)),
              })
            }
            step={0.03}
            value={logSliderVal()}
            valueText={props.draft.eta.toFixed(4)}
          >
            <p class="lr-panel-note">{regime().summary}</p>
          </LabeledSlider>

          <div class="lr-control-stack">
            <LabeledSlider
              label="训练轮数"
              max={25}
              min={1}
              onChange={(next) =>
                props.onChange({
                  ...props.draft,
                  epochs: Number(next),
                  inspectEpoch: Math.min(props.draft.inspectEpoch, Number(next)),
                })
              }
              step={1}
              value={props.draft.epochs}
              valueText={`${props.draft.epochs} 轮`}
            />
            <label class="lr-checkbox-row">
              <Checkbox
                checked={props.draft.showBgd}
                onCheckedChange={(next) =>
                  props.onChange({ ...props.draft, showBgd: next === true })
                }
              >
                <CheckboxIndicator>
                  <Icon name="check" size={12} />
                </CheckboxIndicator>
              </Checkbox>
              <span>叠加全批量梯度下降曲线</span>
            </label>
          </div>
        </div>
      </section>

      <section class="lr-panel-section">
        <h3 class="lr-panel-heading">训练前后，验证短信认得怎么样</h3>
        <div aria-label="训练前后验证短信表现对比" class="lr-baseline-grid" role="group">
          <div class="lr-stat-box">
            <span>训练前（全 0 权重）</span>
            <strong>
              分对 {stats().epoch0Correct} / {stats().valTotal} 条（
              {(stats().epoch0Acc * 100).toFixed(1)}%）
            </strong>
            <small>BCE Loss {(epoch0()?.valLoss ?? BLIND_GUESS_LOSS).toFixed(4)}</small>
          </div>
          <div class="lr-stat-box">
            <span>多数类基线（不学词）</span>
            <strong>
              分对 {stats().majorityCorrect} / {stats().valTotal} 条（
              {(run().baselineAcc * 100).toFixed(1)}%）
            </strong>
            <small>BCE Loss {stats().priorBceLoss.toFixed(4)}</small>
          </div>
          <div
            class={`lr-stat-box ${stats().beatsAccBaseline && stats().beatsBceBaseline ? "is-ok" : "is-warn"}`}
          >
            <span>
              训练后（第 {finalEpoch().epoch} 轮 ·{" "}
              <MathFormula>{String.raw`\eta=${run().eta}`}</MathFormula>）
            </span>
            <strong>
              分对 {stats().finalCorrect} / {stats().valTotal} 条（
              {(finalEpoch().valMetrics.accuracy * 100).toFixed(1)}%）
            </strong>
            <small>
              {stats().beatsAccBaseline ? "已超过" : "未超过"}{" "}
              {(run().baselineAcc * 100).toFixed(1)}% 多数类基线 · BCE{" "}
              {finalEpoch().valLoss.toFixed(4)}
            </small>
          </div>
        </div>

        <ul class="lr-spotlight-list">
          <For each={spotlightMsgs()}>
            {(item) => {
              const isRight = item.pred === item.label;
              return (
                <li class="lr-spotlight-row">
                  <span class={`lr-mini-tag ${item.label === 1 ? "is-spam" : "is-ham"}`}>
                    {item.label === 1 ? "垃圾" : "正常"}
                  </span>
                  <span class="lr-spotlight-text">{item.text}</span>
                  <span class={`lr-spotlight-prob ${isRight ? "is-ok" : "is-bad"}`}>
                    {(item.probability * 100).toFixed(1)}%{" "}
                    {isRight ? "判对" : item.pred === 1 ? "误拦" : "漏报"}
                  </span>
                </li>
              );
            }}
          </For>
        </ul>
      </section>

      <section class="lr-panel-section">
        <LossChartSvg
          bgdHistory={props.draft.showBgd ? run().bgdHistory : undefined}
          history={run().epochsHistory}
          inspectEpoch={inspectIdx()}
          intraTrace={run().intraEpochTrace}
          onSelectEpoch={(epoch) => props.onChange({ ...props.draft, inspectEpoch: epoch })}
          showBgd={props.draft.showBgd}
        />
        <LabeledSlider
          label="回放轮次"
          max={run().epochsHistory.length - 1}
          min={0}
          onChange={(next) => props.onChange({ ...props.draft, inspectEpoch: Number(next) })}
          step={1}
          value={inspectIdx()}
          valueText={`第 ${inspectIdx()} 轮`}
        >
          <p class="lr-panel-note">
            第 0 轮是训练前的权重。拖动滑块，看损失和下面红黑榜怎么一起变。
          </p>
        </LabeledSlider>
      </section>

      <section class="lr-panel-section">
        <WeightSpectrum
          heading="机器自己学到的红黑榜"
          topHam={finalEpoch().topHam}
          topSpam={finalEpoch().topSpam}
          trainCount={MAX_SAMPLE_SIZE}
        />
      </section>

      <section class="lr-panel-section">
        <ExperimentComparison
          metrics={[
            {
              id: "val-loss",
              label: "验证损失",
              value: finalEpoch().valLoss,
              display: finalEpoch().valLoss.toFixed(4),
            },
            {
              id: "val-acc",
              label: "验证准确率",
              value: finalEpoch().valMetrics.accuracy,
              display: `${(finalEpoch().valMetrics.accuracy * 100).toFixed(1)}%`,
            },
          ]}
          parameters={[
            {
              id: "eta",
              label: "学习率 η",
              value: props.draft.eta,
              display: props.draft.eta.toFixed(4),
            },
            {
              id: "epochs",
              label: "训练轮数",
              value: props.draft.epochs,
              display: `${props.draft.epochs}`,
            },
          ]}
        />
      </section>

      <div class="lr-submit-row">
        <Button
          class="button button-primary"
          disabled={props.submitting || isStale()}
          onClick={() => props.onSubmit()}
          type="button"
        >
          {props.submitting
            ? "判题中…"
            : isStale()
              ? "正在重新计算…"
              : `提交第 ${props.stage.index} 关判定`}
        </Button>
        <p class="lr-panel-note">
          训练损失要 ≤ {TRAIN_MAX_TRAIN_LOSS}，验证损失要 ≤ {TRAIN_MAX_VAL_LOSS}。
        </p>
      </div>

      <JudgeVerdictCard
        hasNextStage={props.hasNextStage}
        onNextStage={props.onNextStage}
        passed={props.passed}
        summary={props.result}
      />

      <Show when={props.passed}>
        <Button class="button button-ghost" onClick={() => props.onBonusStage()} type="button">
          选做挑战：把梯度公式亲手推一遍 ↗
        </Button>
      </Show>
    </div>
  );
}
