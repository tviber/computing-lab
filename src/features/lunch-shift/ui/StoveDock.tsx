import { Button } from "@ui-sdk/solid/button";
import { createMemo, createSignal, Show } from "solid-js";
import type { StoveDraft, LunchTestSummary } from "../domain/protocol.ts";
import { describeFullWidthPunctuation, friendlyRunError } from "../domain/runErrors.ts";
import { baselineStoveTable, checkStoveTable, STOVE_STARTER_CODE } from "../domain/stove.ts";
import { practiceRushSeeds, simulateRush } from "../domain/rushScenario.ts";
import { CodeEditor } from "./CodeEditor.tsx";
import { runStoveTable } from "./pyodideRunner.ts";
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
      <header class="lunch-dock-head">
        <div>
          <p class="eyebrow">第 2 关 · 给每张单选灶</p>
          <h2>先救快菜，再管慢菜</h2>
        </div>
        <span class={`lunch-dock-state${props.draft.assignment ? " is-ready" : ""}`}>
          {props.draft.assignment ? "规则已生效" : "先用默认规则"}
        </span>
      </header>
      <p class="lunch-dock-copy lunch-dock-goal">
        别让煮 8 秒的牛肉面把两口灶全堵死——把 B 灶留给加急单或快菜！
      </p>
      <table class="lunch-dock-quickref">
        <thead>
          <tr>
            <th>函数会收到</th>
            <th>意思</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>urgent</code>
            </td>
            <td>是不是加急单（True / False）</td>
          </tr>
          <tr>
            <td>
              <code>cook</code>
            </td>
            <td>这道菜要煮几秒（炒饭 3 / 鸡腿饭 5 / 牛肉面 8）</td>
          </tr>
          <tr>
            <td>
              <code>stove_a_free</code>
            </td>
            <td>普通灶 A 现在空着吗（True / False）</td>
          </tr>
          <tr>
            <td>
              <code>stove_b_free</code>
            </td>
            <td>快道灶 B 现在空着吗（True / False）</td>
          </tr>
        </tbody>
      </table>
      <p class="lunch-dock-copy lunch-dock-returnref">
        <strong>返回哪种：</strong>
        <code>"A"</code> 进普通灶；<code>"B"</code> 进快道灶；<code>"wait"</code>{" "}
        先别下锅，把空灶留给后面的加急单或快菜。
      </p>
      <p class="lunch-dock-copy lunch-dock-example">
        举个例子：普通牛肉面来了，A 灶忙、B 灶空。返回 <code>"wait"</code>，先把 B
        留给马上要来的加急炒饭。
      </p>
      <CodeEditor
        ariaLabel="assign_stove 函数代码"
        disabled={running()}
        value={source()}
        onChange={(code) => props.onChange({ code, assignment: null })}
      />
      <div class="lunch-dock-actions">
        <Button
          class="button button-secondary"
          disabled={running()}
          onClick={() => void run()}
          type="button"
        >
          {running() ? "正在运行…" : "运行这版规则"}
        </Button>
        <Button
          class="button button-primary"
          disabled={props.submitting || !props.draft.assignment}
          onClick={props.onSubmit}
          type="button"
        >
          {props.submitting ? "正在提交…" : "提交判题"}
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
        {props.draft.assignment
          ? "这版规则已经生效。重新开门就能用上。"
          : "还没运行。舞台会先用默认规则：哪口灶空着就放哪口。"}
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
            <p>两组都用自动送餐，只比较分灶规则不同。舞台上的送餐仍由你点。</p>
          </div>
        )}
      </Show>
      <Show when={props.result?.kind === "stove"}>
        <p class="lunch-feedback success">规则已记录。提交后会用隐藏订单检查。</p>
      </Show>
    </section>
  );
}
