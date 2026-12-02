import { Button } from "@ui-sdk/solid/button";
import { createSignal, Show } from "solid-js";
import { createEditorInsertion } from "../../../shared/ui/editorInsert";
import {
  checkPriorityTable,
  PRIORITY_REFERENCE_CODE,
  PRIORITY_STARTER_CODE,
} from "../domain/priority.ts";
import type { FullAutoDraft, LunchTestSummary } from "../domain/protocol.ts";
import { describeFullWidthPunctuation, friendlyRunError } from "../domain/runErrors.ts";
import { checkStoveTable, STOVE_REFERENCE_CODE, STOVE_STARTER_CODE } from "../domain/stove.ts";
import { DockActions, DockError, DockHeader } from "./AutomationDockParts.tsx";
import { CodeEditor } from "./CodeEditor.tsx";
import { PRIORITY_SHORTCUTS, STOVE_SHORTCUTS } from "./dockShortcuts.ts";
import { runPriorityTable, runStoveTable } from "../runtime/pyodideRunner.ts";
import { TouchCodeChips } from "./TouchCodeChips.tsx";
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
  const assignInsertion = createEditorInsertion();
  const queueInsertion = createEditorInsertion();
  const assignSource = () =>
    props.draft.assignCode.trim() ? props.draft.assignCode : STOVE_STARTER_CODE;
  const queueSource = () =>
    props.draft.queueCode.trim() ? props.draft.queueCode : PRIORITY_STARTER_CODE;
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
      if (!assignment.table) throw new Error(assignment.errors[0] ?? "分灶规则还没算完。");
      const priority = checkPriorityTable(await runPriorityTable(queueCode));
      if (!priority.table) throw new Error(priority.errors[0] ?? "排单规则还没算完。");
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
  const fillReference = () => {
    setError(null);
    props.onChange({
      assignCode: STOVE_REFERENCE_CODE,
      assignment: null,
      queueCode: PRIORITY_REFERENCE_CODE,
      priority: null,
    });
  };
  return (
    <section class="lunch-dock" aria-label="整店自动规则">
      <DockHeader
        eyebrow="第 4 关 · 整店自动跑"
        idleLabel="先用默认规则跑"
        ready={ready()}
        readyLabel="两条规则都能用了"
        title="两条规则一起值晚班"
      />
      <p class="lunch-dock-copy lunch-dock-goal">
        <code>assign_stove</code> 管去哪口灶，<code>priority</code> 管谁先下锅。返回 wait
        的单先等着，把灶让给更急的。跑堂自己送，你负责开门、暂停、看结果。
      </p>
      <section class="lunch-answer-card" aria-label="一种过关答案">
        <div class="lunch-answer-head">
          <div>
            <strong>写不出来？先试这一版</strong>
            <span>点【填入这版答案】，跑一遍，再提交。</span>
          </div>
          <Button class="button button-secondary" onClick={fillReference} type="button">
            填入这版答案
          </Button>
        </div>
        <p>
          分灶：加急单、蛋炒饭先走 B；普通牛肉面、鸡腿饭只走 A，A 忙就
          <code>wait</code>。排单：加急加 1 分，wait 过 10 再加 1 分。
        </p>
        <details>
          <summary>看两段完整代码</summary>
          <p>分灶规则</p>
          <pre>{STOVE_REFERENCE_CODE}</pre>
          <p>排单规则</p>
          <pre>{PRIORITY_REFERENCE_CODE}</pre>
        </details>
      </section>
      <p class="eyebrow">1. 先分灶：每张单去哪口灶</p>
      <p class="lunch-dock-note">
        这里的 <code>cook</code> 是秒数：蛋炒饭 3、鸡腿饭 5、牛肉面 8。
      </p>
      <TouchCodeChips
        items={STOVE_SHORTCUTS}
        label="分灶规则快捷插入"
        onInsert={assignInsertion.insertLine}
      />
      <CodeEditor
        ariaLabel="assign_stove 函数代码"
        disabled={running()}
        insertRequest={assignInsertion.request()}
        value={assignSource()}
        onChange={(assignCode) => props.onChange({ ...props.draft, assignCode, assignment: null })}
      />
      <p class="eyebrow">2. 再排单：谁先下锅</p>
      <p class="lunch-dock-note">
        这里的 <code>cook</code> 只用来分长短：1 是短菜，3 是长菜，不是秒数。
        <code>wait</code> 是 0–30，0 是刚到，30 是快超时。可以只用 <code>urgent</code> 和{" "}
        <code>wait</code>。
      </p>
      <TouchCodeChips
        items={PRIORITY_SHORTCUTS}
        label="排单规则快捷插入"
        onInsert={queueInsertion.insertLine}
      />
      <CodeEditor
        ariaLabel="priority 函数代码"
        disabled={running()}
        insertRequest={queueInsertion.request()}
        value={queueSource()}
        onChange={(queueCode) => props.onChange({ ...props.draft, queueCode, priority: null })}
      />
      <DockActions
        canSubmit={ready()}
        onRun={() => void run()}
        onSubmit={props.onSubmit}
        runLabel="运行这两条规则"
        running={running()}
        submitting={props.submitting}
      />
      <DockError message={error()} />
      <p class="lunch-dock-note" role="status">
        {ready()
          ? "两条规则都能用了。重新开门就用这一版。"
          : "先用默认规则也能开门。改完代码，记得点【运行这两条规则】。"}
      </p>
      <Show when={result()}>
        {(summary) => (
          <div class="lunch-dock-metrics" role="status">
            <span>
              <strong>
                {summary().served} / {summary().total}
              </strong>
              准时送到
            </span>
          </div>
        )}
      </Show>
    </section>
  );
}
