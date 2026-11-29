import { Button } from "@ui-sdk/solid/button";
import { createEffect, createSignal, Show } from "solid-js";
import { observationsFromPredictions, type IntakeObservation } from "../domain/aiIntake.ts";
import type { AiIntakeDraft, LunchTestSummary } from "../domain/protocol.ts";
import { describeFullWidthPunctuation, friendlyRunError } from "../domain/runErrors.ts";
import { AI_CONFIRM_BUDGET } from "../domain/stages.ts";
import { CodeEditor } from "./CodeEditor.tsx";
import {
  AiModelStatusBanner,
  NEED_CONFIRM_STARTER,
  useAiIntakeModel,
  type IntakeOrderInput,
} from "./useAiIntakeModel.tsx";
import "./automationDock.css";

export type IntakePrepared = {
  draft: AiIntakeDraft;
  confirmations: Record<string, boolean>;
  observations: Record<string, IntakeObservation>;
};

export function IntakeDock(props: {
  draft: AiIntakeDraft;
  orders: IntakeOrderInput[];
  submitting: boolean;
  result: LunchTestSummary | null;
  onChange: (draft: AiIntakeDraft) => void;
  onSubmit: () => void;
  onPrepared: (payload: IntakePrepared) => void;
}) {
  const model = useAiIntakeModel();
  const [running, setRunning] = createSignal(false);
  const [prepared, setPrepared] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [note, setNote] = createSignal(
    "先让 AI 接单台读 12 位顾客，再在舞台上观察三道菜的匹配条。",
  );

  const source = () =>
    props.draft.confirmCode.trim() ? props.draft.confirmCode : NEED_CONFIRM_STARTER;
  const result = () => (props.result?.kind === "ai-intake" ? props.result : null);
  const ready = () => props.draft.results !== null;

  const run = async (automatic = false) => {
    setRunning(true);
    setError(null);
    setNote(
      automatic ? "模型已就绪，正在自动把 AI 接单台接到舞台…" : "正在让 AI 接单台读取本关顾客…",
    );
    try {
      const confirmCode = source();
      const punct = describeFullWidthPunctuation(confirmCode);
      if (punct) throw new Error(punct);
      const { predictions, confirms, cached } = await model.evaluateConfirm(
        confirmCode,
        props.orders,
      );
      const { confirmations, observations } = observationsFromPredictions(
        predictions,
        props.orders.map((order) => order.id),
        confirms,
      );
      const results = props.orders.map((order, index) => {
        const prediction = predictions[index];
        const confirmed = confirms[index] ?? false;
        return { id: order.id, ticket: prediction.ticket, confirmed };
      });
      const draft: AiIntakeDraft = { confirmCode, results };
      props.onChange(draft);
      props.onPrepared({ draft, confirmations, observations });
      setPrepared(true);
      setNote(
        cached
          ? "接单台已重新判断；模型预测已缓存，舞台同步完成。"
          : "接单台已接入舞台。最高条是 similarity，第一二名差距是 margin。",
      );
    } catch (runError) {
      setError(friendlyRunError(runError instanceof Error ? runError.message : String(runError)));
    } finally {
      setRunning(false);
    }
  };

  let autoRunStarted = false;
  createEffect(
    () => [model.modelStatus(), props.orders.length] as const,
    ([status, orderCount]) => {
      if (autoRunStarted || status !== "ready" || orderCount === 0) return;
      autoRunStarted = true;
      void run(true);
    },
  );

  return (
    <section class="lunch-dock" aria-label="AI 接单台规则">
      <header class="lunch-dock-head">
        <div>
          <p class="eyebrow">第 2 关 · AI 接单台</p>
          <h2>让模型先说“它有多像”</h2>
        </div>
        <span class={`lunch-dock-state${prepared() ? " is-ready" : ""}`}>
          {prepared() ? "已接入舞台" : "等待运行"}
        </span>
      </header>

      <p class="lunch-dock-copy">
        顾客一到，舞台会把这句话同时比对三道菜。
        <strong>最高的一条是 similarity</strong>，<strong>第一、二名的距离是 margin</strong>。
        最高分很低代表“谁都不像”；两条贴得很近代表“拿不准”。两种都值得请顾客再说一遍。
      </p>
      <AiModelStatusBanner model={model} />

      <p class="eyebrow">你写的确认规则</p>
      <CodeEditor
        ariaLabel="need_confirm 函数代码"
        disabled={running()}
        onChange={(confirmCode) => {
          setPrepared(false);
          setNote("规则已修改，重新运行后舞台才会换用新的确认判断。");
          props.onChange({ ...props.draft, confirmCode, results: null });
        }}
        value={source()}
      />

      <div class="lunch-dock-actions">
        <Button
          class="button button-secondary"
          disabled={running() || model.modelStatus() !== "ready" || props.orders.length === 0}
          onClick={() => void run()}
          type="button"
        >
          {running() ? "接单台推理中…" : "运行并同步到舞台"}
        </Button>
        <Button
          class="button button-primary"
          disabled={props.submitting || !ready()}
          onClick={() => props.onSubmit()}
          type="button"
        >
          {props.submitting ? "判定中…" : "提交这版接单规则"}
        </Button>
        <span class="lunch-dock-note">过关线：12 张全对，确认不超过 {AI_CONFIRM_BUDGET} 次。</span>
      </div>

      <Show when={error()}>
        {(message) => (
          <p class="test-error" role="alert">
            {message()}
          </p>
        )}
      </Show>
      <p class="lunch-dock-note" role="status">
        {note()}
      </p>

      <Show when={result()}>
        {(summary) => (
          <div class="lunch-dock-metrics" role="status">
            <span>
              <strong>
                {summary().correct} / {summary().total}
              </strong>
              小票正确
            </span>
            <span>
              <strong>{summary().confirmed}</strong>
              次确认（≤ {AI_CONFIRM_BUDGET}）
            </span>
            <p>
              {summary()
                .orders?.filter((order) => order.rescued)
                .map((order) => order.id)
                .join("、") || "还没有拦下遗漏"}
              是被你叫回来复核的订单。
            </p>
          </div>
        )}
      </Show>
    </section>
  );
}
