import { Button } from "@ui-sdk/solid/button";
import { createSignal, Show } from "solid-js";
import { checkPriorityTable } from "../domain/priority.ts";
import type { FullAutoDraft, LunchTestSummary } from "../domain/protocol.ts";
import { describeFullWidthPunctuation, friendlyRunError } from "../domain/runErrors.ts";
import { checkStoveTable, STOVE_STARTER_CODE } from "../domain/stove.ts";
import { CodeEditor } from "./CodeEditor.tsx";
import { QUEUE_STARTER } from "./PriorityDock.tsx";
import { runPriorityTable, runStoveTable } from "./pyodideRunner.ts";
import "./automationDock.css";

export function FullAutoDock(props: {
  draft: FullAutoDraft;
  submitting: boolean;
  result: LunchTestSummary | null;
  onChange: (draft: FullAutoDraft) => void;
  onSubmit: () => void;
}) {
  const [running, setRunning] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const assignSource = () =>
    props.draft.assignCode.trim() ? props.draft.assignCode : STOVE_STARTER_CODE;
  const queueSource = () => (props.draft.queueCode.trim() ? props.draft.queueCode : QUEUE_STARTER);
  const ready = () => props.draft.assignment !== null && props.draft.priority !== null;
  const result = () => (props.result?.kind === "final" ? props.result : null);
  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      const assignCode = assignSource();
      const queueCode = queueSource();
      const punct =
        describeFullWidthPunctuation(assignCode) ?? describeFullWidthPunctuation(queueCode);
      if (punct) throw new Error(punct);
      const assignment = checkStoveTable(await runStoveTable(assignCode));
      if (!assignment.table) throw new Error(assignment.errors[0] ?? "分灶表不完整。");
      const priority = checkPriorityTable(await runPriorityTable(queueCode));
      if (!priority.table) throw new Error(priority.errors[0] ?? "priority 表不完整。");
      props.onChange({
        assignCode,
        assignment: assignment.table,
        queueCode,
        priority: priority.table,
      });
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
        <span class={`lunch-dock-state${ready() ? " is-ready" : ""}`}>
          {ready() ? "系统已挂载" : "可预览默认规则"}
        </span>
      </header>
      <p class="lunch-dock-copy">
        <code>priority</code> 决定先看谁，<code>assign_stove</code> 决定去哪口灶；返回 wait
        的单继续排队，不挡住后面的快菜。跑堂自动按剩余耐心送餐。开店后只需观察、暂停、倍速和复盘。
      </p>
      <p class="eyebrow">快慢灶分流规则</p>
      <CodeEditor
        ariaLabel="assign_stove 函数代码"
        disabled={running()}
        value={assignSource()}
        onChange={(assignCode) => props.onChange({ ...props.draft, assignCode, assignment: null })}
      />
      <p class="eyebrow">厨房排单规则</p>
      <CodeEditor
        ariaLabel="priority 函数代码"
        disabled={running()}
        value={queueSource()}
        onChange={(queueCode) => props.onChange({ ...props.draft, queueCode, priority: null })}
      />
      <div class="lunch-dock-actions">
        <Button
          class="button button-secondary"
          disabled={running()}
          onClick={() => void run()}
          type="button"
        >
          {running() ? "挂载系统中…" : "运行并挂载到舞台"}
        </Button>
        <Button
          class="button button-primary"
          disabled={props.submitting || !ready()}
          onClick={props.onSubmit}
          type="button"
        >
          {props.submitting ? "判定中…" : "提交全自动系统"}
        </Button>
      </div>
      <Show when={error()}>
        {(message) => (
          <p class="test-error" role="alert">
            {message()}
          </p>
        )}
      </Show>
      <p class="lunch-dock-note" role="status">
        {ready()
          ? "系统已挂载，重新开店即可观察本版规则。"
          : "未修改的 starter 可直接预览。修改函数后，请运行并挂载。"}
      </p>
      <Show when={result()}>
        {(summary) => (
          <div class="lunch-dock-metrics" role="status">
            <span>
              <strong>
                {summary().served} / {summary().total}
              </strong>
              准时送达
            </span>
          </div>
        )}
      </Show>
    </section>
  );
}
