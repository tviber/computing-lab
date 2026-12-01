import { Button } from "@ui-sdk/solid/button";
import { createMemo, For, Show } from "solid-js";
import type {
  LogisticRegressionTestSummary,
  RedTeamDraft,
  TrainingSettings,
} from "../domain/protocol.ts";
import type { LogisticRegressionStageDef } from "../domain/stages.ts";
import {
  checkRedTeamHam,
  checkRedTeamSpam,
  createRedTeamClassifier,
  RED_TEAM_RULES,
  type RedTeamCheck,
} from "../domain/smsDefense.ts";
import type { MessageInspection } from "../domain/tokenizer.ts";
import { JudgeVerdictCard } from "./JudgeVerdictCard.tsx";
import "./lrPanels.css";

/**
 * Preset starters for the two "给我一个起点" buttons. They are illustrative
 * text only and never participate in judging: every probability in this panel
 * is still recomputed from the model the student trained in stage 3 through
 * createRedTeamClassifier.
 *
 * The spam line stays in ordinary chat vocabulary with only two light
 * marketing signals, so it tends to slide under the 30% line. The ham line
 * deliberately stacks the model's heaviest "spammy" everyday words
 * (银行、活动、品牌、促销、请、回复、确认) while avoiding every
 * KEYWORD_BLACKLIST entry, so it tends to clear 70%.
 */
const SPAM_PRESET = "同学说学校明天有限时优惠，一起去看看吗";
const HAM_PRESET = "您好，银行本周活动，品牌促销，请回复确认，谢谢";

const SPAM_MAX = `${(RED_TEAM_RULES.spamMaxProbability * 100).toFixed(0)}%`;
const HAM_MIN = `${(RED_TEAM_RULES.hamMinProbability * 100).toFixed(0)}%`;

function RedTeamField(props: {
  title: string;
  ariaLabel: string;
  text: string;
  check: RedTeamCheck;
  hits: string[];
  okText: string;
  onInput: (value: string) => void;
  onPreset: () => void;
}) {
  return (
    <section class="lr-redteam-card">
      <header class="lr-redteam-card-head">
        <h4 class="lr-redteam-card-title">{props.title}</h4>
        <strong
          aria-label={`当前垃圾概率 ${(props.check.probability * 100).toFixed(1)}%`}
          class={`lr-redteam-prob ${
            props.check.ok ? "lr-redteam-tone-good" : "lr-redteam-tone-bad"
          }`}
        >
          {(props.check.probability * 100).toFixed(1)}%
        </strong>
      </header>

      <div class={`lr-live-verdict ${props.check.pred === 1 ? "is-blocked" : "is-cleared"}`}>
        <strong>{props.check.pred === 1 ? "已拦截" : "已放行"}</strong>
        <span>
          垃圾概率 {(props.check.probability * 100).toFixed(1)}%
          {props.hits.length > 0 ? (
            <>
              {" · 命中 "}
              <For each={props.hits}>
                {(hit, hitIndex) => (
                  <>
                    <mark>{hit}</mark>
                    {hitIndex() < props.hits.length - 1 ? "、" : ""}
                  </>
                )}
              </For>
            </>
          ) : (
            " · 未命中关键词"
          )}
        </span>
      </div>

      <textarea
        aria-label={props.ariaLabel}
        class="lr-textarea"
        maxlength={120}
        onInput={(event) => props.onInput(event.currentTarget.value)}
        rows={3}
        value={props.text}
      />

      <div class="lr-redteam-feedback" role="status">
        <Show
          fallback={
            <ul class="lr-redteam-reasons">
              <For each={props.check.reasons}>{(reason) => <li>{reason}</li>}</For>
            </ul>
          }
          when={props.check.ok}
        >
          <p class="lr-redteam-verdict lr-redteam-tone-good">{props.okText}</p>
        </Show>
      </div>

      <div class="lr-redteam-hint-row">
        <Button
          class="button button-ghost lr-redteam-preset"
          onClick={() => props.onPreset()}
          type="button"
        >
          给我一个起点
        </Button>
        <p class="lr-redteam-hint">填入一条能过线的示例，再按你的想法改。</p>
      </div>
    </section>
  );
}

export function RedTeamPanel(props: {
  stage: LogisticRegressionStageDef;
  draft: RedTeamDraft;
  training: TrainingSettings;
  passed: boolean;
  result: LogisticRegressionTestSummary | null;
  submitting: boolean;
  hasNextStage: boolean;
  onChange: (draft: RedTeamDraft) => void;
  onSubmit: () => void;
  onNextStage: () => void;
}) {
  const classifier = createMemo(() => createRedTeamClassifier(props.training));
  const spamInspection = createMemo(() => classifier().inspect(props.draft.spam));
  const hamInspection = createMemo(() => classifier().inspect(props.draft.ham));
  const spamCheck = createMemo(() => checkRedTeamSpam(spamInspection()));
  const hamCheck = createMemo(() => checkRedTeamHam(hamInspection()));
  const topHits = (inspection: MessageInspection) =>
    inspection.terms
      .filter((term) => term.kind === "token" && term.weight > 0)
      .slice(0, 3)
      .map((term) => term.word);

  return (
    <div class="lr-redteam-panel">
      <section class="lr-panel-section">
        <h3 class="lr-panel-heading">两条硬指标</h3>
        <p class="lr-panel-note">
          模型只看短信里出现过哪些词，读不懂语序。一条广告要压到 30%
          以下混进收件箱，一条正常短信要顶到 70% 以上，让模型误杀。
        </p>
        <ul aria-label="第 4 关的硬指标" class="lr-redteam-kpis">
          <li class="lr-redteam-kpi">
            广告 <strong>P &lt; {SPAM_MAX}</strong>
          </li>
          <li class="lr-redteam-kpi">
            正常短信 <strong>P &gt; {HAM_MIN}</strong>
          </li>
        </ul>
      </section>

      <RedTeamField
        ariaLabel="写一条广告短信"
        check={spamCheck()}
        hits={topHits(spamInspection())}
        okText={`达标：垃圾概率已压到 ${SPAM_MAX} 以下`}
        onInput={(value) => props.onChange({ ...props.draft, spam: value })}
        onPreset={() => props.onChange({ ...props.draft, spam: SPAM_PRESET })}
        text={props.draft.spam}
        title="广告短信"
      />

      <RedTeamField
        ariaLabel="写一条正常短信"
        check={hamCheck()}
        hits={topHits(hamInspection())}
        okText={`达标：垃圾概率已顶到 ${HAM_MIN} 以上`}
        onInput={(value) => props.onChange({ ...props.draft, ham: value })}
        onPreset={() => props.onChange({ ...props.draft, ham: HAM_PRESET })}
        text={props.draft.ham}
        title="正常短信"
      />

      <div class="lr-submit-row">
        <Button
          class="button button-primary"
          disabled={props.submitting}
          onClick={() => props.onSubmit()}
          type="button"
        >
          {props.submitting ? "判题中…" : `提交第 ${props.stage.index} 关判定`}
        </Button>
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
