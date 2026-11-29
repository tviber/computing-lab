import { Button } from "@ui-sdk/solid/button";
import { For, Show } from "solid-js";

export type StageIntroAction = "start" | "preview" | "rules" | "resume" | "skip";

type PipelineState = "auto" | "new" | "manual" | "done" | "now-auto";

const PIPELINE_STATE_LABEL: Record<PipelineState, string> = {
  auto: "已自动",
  new: "这一关你来写",
  manual: "你来做",
  done: "已完成",
  "now-auto": "这一关开始自动",
};

const PIPELINES: Record<3 | 4 | 5, readonly { label: string; state: PipelineState }[]> = {
  3: [
    { label: "接单", state: "auto" },
    { label: "分灶", state: "auto" },
    { label: "排单", state: "new" },
    { label: "送餐", state: "manual" },
  ],
  4: [
    { label: "接单", state: "auto" },
    { label: "分灶", state: "auto" },
    { label: "排单", state: "auto" },
    { label: "送餐", state: "now-auto" },
  ],
  5: [
    { label: "晚市", state: "done" },
    { label: "补偿", state: "new" },
  ],
};

const STAGE_GOALS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: "先点小票，再点灶；菜熟了再点它送餐。先把手感找回来！",
  2: "别让煮 8 秒的牛肉面把两口灶全堵死——把 B 灶留给急单或快菜！",
  3: "这一关你写分数：谁最等不起，谁先下锅。",
  4: "分灶、排单、送餐都由规则完成。你负责看它怎么撑过晚高峰。",
  5: "晚市结束，按真正出问题的订单补偿：少差评，也别超预算。",
};

function StageOneCard() {
  return (
    <>
      <div class="rush-intro-steps">
        <div class="rush-intro-step">
          <span class="rush-intro-step-icon" aria-hidden="true">
            🧾
          </span>
          <span class="rush-intro-step-number">①</span>
          <strong>点小票，再点灶</strong>
          <small>小票进 A 或 B 灶，锅就开始转。</small>
        </div>
        <div class="rush-intro-step">
          <span class="rush-intro-step-icon" aria-hidden="true">
            🍽️
          </span>
          <span class="rush-intro-step-number">②</span>
          <strong>菜熟了点盘，端给顾客</strong>
          <small>跑堂一次只能送一盘，先送最等不起的。</small>
        </div>
      </div>
      <p class="rush-intro-tip">牛肉面要煮 8 秒，别把两口灶全堵死！</p>
      <div class="rush-intro-recipes" aria-label="出餐时间速查">
        <span>🍚 蛋炒饭 3 秒</span>
        <span>🍗 鸡腿饭 5 秒</span>
        <span>🍜 牛肉面 8 秒</span>
      </div>
    </>
  );
}

function StageTwoComic() {
  return (
    <div class="rush-comic" aria-label="堵灶与分灶对比">
      <div class="rush-comic-panel is-bad">
        <span class="rush-comic-kicker">默认规则：有空灶就放</span>
        <div class="rush-comic-orders">
          <span>🍜 牛肉面 8s</span>
          <span>🍜 牛肉面 8s</span>
        </div>
        <div class="rush-comic-stoves" aria-hidden="true">
          <span>A 被占住</span>
          <span>B 也被占住</span>
        </div>
        <p class="rush-comic-result">⚡ 加急炒饭没灶可用，等到顾客离席</p>
      </div>
      <div class="rush-comic-panel is-good">
        <span class="rush-comic-kicker">你的规则：把 B 留出来</span>
        <div class="rush-comic-badge">B 灶 · ⚡快道</div>
        <div class="rush-comic-move">
          <span>🍜 普通牛肉面</span>
          <b>先等一等 → "wait"</b>
        </div>
        <p class="rush-comic-result">B 留着，加急炒饭进锅，准时送到</p>
      </div>
    </div>
  );
}

function AutomationPipeline(props: { stage: 3 | 4 | 5 }) {
  return (
    <ol class="rush-intro-pipeline" aria-label="这一关谁做什么">
      <For each={PIPELINES[props.stage]}>
        {(step, index) => (
          <li class={`is-${step.state}`}>
            <span>{step.label}</span>
            <b>{PIPELINE_STATE_LABEL[step.state]}</b>
            <Show when={index() < PIPELINES[props.stage].length - 1}>
              <i aria-hidden="true">→</i>
            </Show>
          </li>
        )}
      </For>
    </ol>
  );
}

export function StageIntroOverlay(props: {
  stage: 1 | 2 | 3 | 4 | 5;
  passed: boolean;
  started: boolean;
  ended: boolean;
  onAction: (action: StageIntroAction) => void;
}) {
  const primaryLabel = () => {
    if (props.started && !props.ended) return "继续本关";
    if (props.stage === 1) return "开门营业";
    if (props.stage === 2) return "看默认规则怎么堵灶";
    return "开始这一关";
  };
  const primaryAction = (): StageIntroAction =>
    props.started && !props.ended ? "resume" : props.stage === 2 ? "preview" : "start";

  return (
    <div
      aria-labelledby={`rush-intro-title-${props.stage}`}
      aria-modal="true"
      class="rush-intro-overlay"
      role="dialog"
    >
      <div class="rush-intro-card">
        <header class="rush-intro-head">
          <div>
            <p class="eyebrow">第 {props.stage} 关 · 开场</p>
            <h3 id={`rush-intro-title-${props.stage}`}>{STAGE_GOALS[props.stage]}</h3>
          </div>
          <Show when={props.passed}>
            <span class="rush-intro-passed">本关已通过</span>
          </Show>
        </header>

        <Show when={props.stage === 1}>
          <StageOneCard />
        </Show>
        <Show when={props.stage === 2}>
          <StageTwoComic />
        </Show>
        <Show when={props.stage === 3 || props.stage === 4 || props.stage === 5}>
          <AutomationPipeline stage={props.stage as 3 | 4 | 5} />
        </Show>

        <div class="rush-intro-actions">
          <Button
            class="button button-primary"
            onClick={() => props.onAction(primaryAction())}
            type="button"
          >
            {primaryLabel()}
          </Button>
          <Show when={props.stage === 2}>
            <Button
              class="button button-secondary"
              onClick={() => props.onAction("rules")}
              type="button"
            >
              写我的分灶规则
            </Button>
          </Show>
          <Show when={props.passed}>
            <button class="rush-intro-skip" onClick={() => props.onAction("skip")} type="button">
              跳过引导
            </button>
          </Show>
        </div>
        <p class="rush-intro-footnote">
          {props.stage === 4
            ? "不会写也没关系：右边有“一种能过关的答案”，可以直接填入。"
            : props.stage === 2
              ? "先看看问题，再去右边写你的规则。"
              : "随时点舞台左下角的【规则卡】重新打开。"}
        </p>
      </div>
    </div>
  );
}
