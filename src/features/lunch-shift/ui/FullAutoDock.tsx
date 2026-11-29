import { Button } from "@ui-sdk/solid/button";
import { createSignal, Show } from "solid-js";
import { observationsFromPredictions, type IntakeObservation } from "../domain/aiIntake.ts";
import { checkPriorityTable } from "../domain/priority.ts";
import type { AiDraft, LunchTestSummary } from "../domain/protocol.ts";
import { describeFullWidthPunctuation, friendlyRunError } from "../domain/runErrors.ts";
import { AI_CONFIRM_BUDGET, AI_PASS_CORRECT, AI_SERVED_MIN } from "../domain/stages.ts";
import { CodeEditor } from "./CodeEditor.tsx";
import { QUEUE_STARTER } from "./PriorityDock.tsx";
import { runPriorityTable } from "./pyodideRunner.ts";
import {
  AiModelStatusBanner,
  NEED_CONFIRM_STARTER,
  useAiIntakeModel,
  type IntakeOrderInput,
} from "./useAiIntakeModel.tsx";
import "./automationDock.css";

export type FullAutoPrepared = {
  draft: AiDraft;
  confirmations: Record<string, boolean>;
  observations: Record<string, IntakeObservation>;
  table: number[];
};

export function FullAutoDock(props: {
  draft: AiDraft;
  orders: IntakeOrderInput[];
  submitting: boolean;
  result: LunchTestSummary | null;
  onChange: (draft: AiDraft) => void;
  onSubmit: () => void;
  onPrepared: (payload: FullAutoPrepared) => void;
}) {
  const model = useAiIntakeModel();
  const [running, setRunning] = createSignal(false);
  const [prepared, setPrepared] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [note, setNote] = createSignal(
    "运行一次，把接单台和排单机都挂到舞台上；之后点“全自动开店”即可观察。",
  );

  const confirmSource = () =>
    props.draft.confirmCode.trim() ? props.draft.confirmCode : NEED_CONFIRM_STARTER;
  const queueSource = () => (props.draft.queueCode.trim() ? props.draft.queueCode : QUEUE_STARTER);
  const ready = () => props.draft.results !== null && props.draft.priority !== null;
  const result = () => (props.result?.kind === "final" ? props.result : null);

  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      const confirmCode = confirmSource();
      const queueCode = queueSource();
      const punct =
        describeFullWidthPunctuation(confirmCode) ?? describeFullWidthPunctuation(queueCode);
      if (punct) throw new Error(punct);
      const { predictions, confirms, cached } = await model.evaluateConfirm(
        confirmCode,
        props.orders,
      );
      const priority = checkPriorityTable(await runPriorityTable(queueCode));
      if (priority.table === null) throw new Error(priority.errors[0] ?? "priority 表不完整。");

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
      const draft: AiDraft = {
        confirmCode,
        results,
        queueCode,
        priority: priority.table,
      };
      props.onChange(draft);
      props.onPrepared({
        draft,
        confirmations,
        observations,
        table: priority.table,
      });
      setPrepared(true);
      setNote(
        cached
          ? "系统已挂载；模型预测来自缓存，可以直接全自动开店。"
          : "系统已挂载：接单、排单和送餐都不再需要手点。",
      );
    } catch (runError) {
      setError(friendlyRunError(runError instanceof Error ? runError.message : String(runError)));
    } finally {
      setRunning(false);
    }
  };

  return (
    <section class="lunch-dock" aria-label="全自动餐馆系统">
      <header class="lunch-dock-head">
        <div>
          <p class="eyebrow">第 4 关 · 全自动</p>
          <h2>把两个函数同时挂上去</h2>
        </div>
        <span class={`lunch-dock-state${prepared() ? " is-ready" : ""}`}>
          {prepared() ? "系统已挂载" : "等待运行"}
        </span>
      </header>

      <p class="lunch-dock-copy">
        点一次运行，接单台按 <code>need_confirm</code> 决定是否追问，厨房按 <code>priority</code>{" "}
        自动下锅，跑堂自动出餐。之后只观察、暂停、倍速和复盘。
      </p>
      <AiModelStatusBanner model={model} />

      <p class="eyebrow">接单台规则</p>
      <CodeEditor
        ariaLabel="need_confirm 函数代码"
        disabled={running()}
        onChange={(confirmCode) => {
          setPrepared(false);
          props.onChange({ ...props.draft, confirmCode, results: null });
        }}
        value={confirmSource()}
      />

      <p class="eyebrow">厨房排单规则</p>
      <CodeEditor
        ariaLabel="priority 函数代码"
        disabled={running()}
        onChange={(queueCode) => {
          setPrepared(false);
          props.onChange({ ...props.draft, queueCode, priority: null });
        }}
        value={queueSource()}
      />

      <div class="lunch-dock-actions">
        <Button
          class="button button-secondary"
          disabled={running() || model.modelStatus() !== "ready" || props.orders.length === 0}
          onClick={() => void run()}
          type="button"
        >
          {running() ? "挂载系统中…" : "运行并挂载到舞台"}
        </Button>
        <Button
          class="button button-primary"
          disabled={props.submitting || !ready()}
          onClick={() => props.onSubmit()}
          type="button"
        >
          {props.submitting ? "判定中…" : "提交全自动系统"}
        </Button>
        <span class="lunch-dock-note">
          过关线：记对 ≥{AI_PASS_CORRECT}，确认 ≤{AI_CONFIRM_BUDGET}，记对且准时 ≥{AI_SERVED_MIN}。
        </span>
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
              次确认
            </span>
            <span>
              <strong>
                {summary().served} / {summary().total}
              </strong>
              记对且准时
            </span>
          </div>
        )}
      </Show>
    </section>
  );
}
