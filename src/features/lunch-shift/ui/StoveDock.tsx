import { createMemo, createSignal, Show } from "solid-js";
import { createEditorInsertion } from "../../../shared/ui/editorInsert";
import type { StoveDraft, LunchTestSummary } from "../domain/protocol.ts";
import { describeFullWidthPunctuation, friendlyRunError } from "../domain/runErrors.ts";
import { baselineStoveTable, checkStoveTable, STOVE_STARTER_CODE } from "../domain/stove.ts";
import { practiceRushSeeds, simulateRush } from "../domain/rushScenario.ts";
import { DockActions, DockError, DockHeader } from "./AutomationDockParts.tsx";
import { CodeEditor } from "./CodeEditor.tsx";
import { STOVE_SHORTCUTS } from "./dockShortcuts.ts";
import { runStoveTable } from "../runtime/pyodideRunner.ts";
import { TouchCodeChips } from "./TouchCodeChips.tsx";
import "./automationDock.css";

export function StoveDock(props: {
  draft: StoveDraft;
  submitting: boolean;
  result: LunchTestSummary | null;
  onChange: (draft: StoveDraft) => void;
  onSubmit: () => void;
}) {
  const [running, setRunning] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const insertion = createEditorInsertion();
  const source = () => (props.draft.code.trim() ? props.draft.code : STOVE_STARTER_CODE);
  const comparison = createMemo(() => {
    if (!props.draft.assignment) return null;
    const seeds = practiceRushSeeds();
    return {
      report: simulateRush(seeds, props.draft.assignment).report,
      baseline: simulateRush(seeds, baselineStoveTable()).report,
    };
  });
  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      const code = source();
      const punct = describeFullWidthPunctuation(code);
      if (punct) throw new Error(punct);
      const check = checkStoveTable(await runStoveTable(code));
      if (!check.table) throw new Error(check.errors[0] ?? "分灶规则还没算完。");
      props.onChange({ code, assignment: check.table });
    } catch (runError) {
      setError(friendlyRunError(runError instanceof Error ? runError.message : String(runError)));
    } finally {
      setRunning(false);
    }
  };
  return (
    <section class="lunch-dock" aria-label="快慢灶分流规则">
      <DockHeader
        eyebrow="第 2 关 · 给每张单选灶"
        idleLabel="先用默认规则跑"
        ready={Boolean(props.draft.assignment)}
        readyLabel="这版规则能用了"
        title="B 灶先留给快单"
      />
      <p class="lunch-dock-copy lunch-dock-goal">
        牛肉面要煮 8 秒。别让两碗面把 A、B 都占住，B 要留给加急单和蛋炒饭。
      </p>
      <table class="lunch-dock-quickref">
        <thead>
          <tr>
            <th>参数</th>
            <th>它是什么</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>urgent</code>
            </td>
            <td>True 是加急，False 是普通</td>
          </tr>
          <tr>
            <td>
              <code>cook</code>
            </td>
            <td>还要煮几秒：蛋炒饭 3、鸡腿饭 5、牛肉面 8</td>
          </tr>
          <tr>
            <td>
              <code>stove_a_free</code>
            </td>
            <td>A 灶空着吗：True 空着，False 在用</td>
          </tr>
          <tr>
            <td>
              <code>stove_b_free</code>
            </td>
            <td>B 灶空着吗：True 空着，False 在用</td>
          </tr>
        </tbody>
      </table>
      <p class="lunch-dock-copy lunch-dock-returnref">
        <strong>返回什么：</strong>
        <code>"A"</code> 进 A 灶；<code>"B"</code> 进 B 灶；<code>"wait"</code>{" "}
        先别下锅，把灶留给后面的急单或快菜。
      </p>
      <p class="lunch-dock-copy lunch-dock-example">
        比如，普通牛肉面来了，A 正忙、B 空着。返回 <code>"wait"</code>，把 B
        留给马上要来的加急炒饭。
      </p>
      <TouchCodeChips
        items={STOVE_SHORTCUTS}
        label="分灶规则快捷插入"
        onInsert={insertion.insertLine}
      />
      <CodeEditor
        ariaLabel="assign_stove 函数代码"
        disabled={running()}
        insertRequest={insertion.request()}
        value={source()}
        onChange={(code) => props.onChange({ code, assignment: null })}
      />
      <DockActions
        canSubmit={Boolean(props.draft.assignment)}
        onRun={() => void run()}
        onSubmit={props.onSubmit}
        runLabel="运行这版规则"
        running={running()}
        submitting={props.submitting}
      />
      <DockError message={error()} />
      <p class="lunch-dock-note" role="status">
        {props.draft.assignment
          ? "这版规则能用了。重新开门就会按它走。"
          : "还没跑这版规则。舞台先按默认来：哪口空就放哪口。"}
      </p>
      <Show when={comparison()}>
        {(value) => (
          <div class="lunch-dock-metrics" role="status">
            <span>
              <strong>
                {value().report.urgentOnTime} / {value().report.urgentTotal}
              </strong>
              你的规则：加急单准时
            </span>
            <span>
              <strong>
                {value().baseline.urgentOnTime} / {value().baseline.urgentTotal}
              </strong>
              默认规则：加急单准时
            </span>
            <span>
              <strong>{value().report.urgentOnTime - value().baseline.urgentOnTime}</strong>
              多救回几张加急单
            </span>
            <p>两边都让跑堂自动送，只比分灶。舞台上的菜还是你点着送。</p>
          </div>
        )}
      </Show>
      <Show when={props.result?.kind === "stove"}>
        <p class="lunch-feedback success">规则记下了。提交后会拿一套没给你看过的订单再跑一遍。</p>
      </Show>
    </section>
  );
}
