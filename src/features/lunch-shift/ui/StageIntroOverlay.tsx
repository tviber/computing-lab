import { Button } from "@ui-sdk/solid/button";
import { For, Show } from "solid-js";

export type StageIntroAction = "start" | "preview" | "rules" | "resume" | "skip" | "restart";

type PipelineState = "auto" | "new" | "manual" | "done" | "now-auto";

const PIPELINE_STATE_LABEL: Record<PipelineState, string> = {
  auto: "规则在做",
  new: "你来写",
  manual: "你来点",
  done: "做完了",
  "now-auto": "也交给规则",
};

const PIPELINES: Record<3 | 4, readonly { label: string; state: PipelineState }[]> = {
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
};

const STAGE_GOALS: Record<1 | 2 | 3 | 4, string> = {
  1: "先点小票，再点灶。菜熟了，再点小票让跑堂端走。",
  2: "牛肉面要煮 8 秒。两口灶都塞给它，急单就没路了。",
  3: "这一关你排先后：谁最等不起，谁先下锅。",
  4: "分灶、排单、送餐都由规则完成。暂停时检查哪一步卡住。",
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
          <strong>菜熟了，点小票送餐</strong>
          <small>跑堂一次只能端一盘。先送快等不及的那桌。</small>
        </div>
      </div>
      <p class="rush-intro-tip">牛肉面要煮 8 秒，别让两碗面把 A、B 都占住。</p>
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
        <span class="rush-comic-kicker">默认规则：哪口空就放哪口</span>
        <div class="rush-comic-orders">
          <span>🍜 牛肉面 8s</span>
          <span>🍜 牛肉面 8s</span>
        </div>
        <div class="rush-comic-stoves" aria-hidden="true">
          <span>A 被占住</span>
          <span>B 也被占住</span>
        </div>
        <p class="rush-comic-result">⚡ 加急炒饭没灶可用，等到客人走了</p>
      </div>
      <div class="rush-comic-panel is-good">
        <span class="rush-comic-kicker">你的规则：B 只给快单</span>
        <div class="rush-comic-badge">B 灶 · ⚡快道</div>
        <div class="rush-comic-move">
          <span>🍜 普通牛肉面</span>
          <b>先等一等 → "wait"</b>
        </div>
        <p class="rush-comic-result">B 空着，加急炒饭下锅，准时送到</p>
      </div>
    </div>
  );
}

function AutomationPipeline(props: { stage: 3 | 4 }) {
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
  stage: 1 | 2 | 3 | 4;
  passed: boolean;
  started: boolean;
  ended: boolean;
  onAction: (action: StageIntroAction) => void;
}) {
  const primaryLabel = () => {
    if (props.started && !props.ended) return "继续本关";
    if (props.started && props.ended) return "再开一局";
    if (props.stage === 1) return "开门营业";
    if (props.stage === 2) return "看默认规则怎么堵灶";
    return "开始这一关";
  };
  const primaryAction = (): StageIntroAction => {
    if (props.started && !props.ended) return "resume";
    if (props.started && props.ended) return "restart";
    return props.stage === 2 ? "preview" : "start";
  };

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
        <Show when={props.stage === 3 || props.stage === 4}>
          <AutomationPipeline stage={props.stage as 3 | 4} />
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
        <Show when={props.stage === 1}>
          <p class="rush-intro-footnote">
            第 1 关以 0.5× 慢速练习开场，你也可以随时暂停或调快节奏。
          </p>
        </Show>
        <p class="rush-intro-footnote">
          {props.stage === 4
            ? "写不出来就点右边【填入这版答案】，先跑通，再慢慢改。"
            : props.stage === 2
              ? "先看堵在哪儿，再回右边写规则。"
              : "想看这页，随时点舞台左下角的【规则卡】。"}
        </p>
      </div>
    </div>
  );
}
