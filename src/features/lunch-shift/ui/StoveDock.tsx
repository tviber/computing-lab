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
      if (!check.table) throw new Error(check.errors[0] ?? "分灶表不完整。");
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
          <p class="eyebrow">第 2 关 · 自动分灶机</p>
          <h2>给加急快菜留一口灶</h2>
        </div>
        <span class={`lunch-dock-state${props.draft.assignment ? " is-ready" : ""}`}>
          {props.draft.assignment ? "已接入舞台" : "可预览默认规则"}
        </span>
      </header>
      <p class="lunch-dock-copy">
        两碗牛肉面先到，把两口灶占满，后到的加急炒饭就来不及了。A 是普通灶，B 是快道灶。
        <code>assign_stove</code> 返回 <code>"A"</code>、<code>"B"</code> 或 <code>"wait"</code>。
        等待的慢单会留在队列，后面的快单仍能尝试分灶，这就是避免队头阻塞。
      </p>
      <p class="lunch-dock-copy">
        cook 是烹煮时长档位：3 / 5 / 8（舞台实际约 3.5 / 5 / 7.5 秒）。灶空闲时对应参数为
        True。本关你仍负责先给哪桌送餐。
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
          {running() ? "运行分灶中…" : "运行并同步到舞台"}
        </Button>
        <Button
          class="button button-primary"
          disabled={props.submitting || !props.draft.assignment}
          onClick={props.onSubmit}
          type="button"
        >
          {props.submitting ? "判定中…" : "提交这版分灶规则"}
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
          ? "规则已接入舞台，重新开店即可观察。"
          : "未修改 starter 时可直接开店看堵灶；修改后请运行同步。"}
      </p>
      <Show when={comparison()}>
        {(value) => (
          <div class="lunch-dock-metrics" role="status">
            <span>
              <strong>
                {value().report.urgentOnTime} / {value().report.urgentTotal}
              </strong>
              你的规则 · 加急准时
            </span>
            <span>
              <strong>
                {value().baseline.urgentOnTime} / {value().baseline.urgentTotal}
              </strong>
              无分流 · 加急准时
            </span>
            <span>
              <strong>{value().report.urgentOnTime - value().baseline.urgentOnTime}</strong>
              多救下的加急单
            </span>
            <p>同样自动送餐的对照回放，隔离分灶规则的效果。实际舞台仍由你送餐。</p>
          </div>
        )}
      </Show>
      <Show when={props.result?.kind === "stove"}>
        <p class="lunch-feedback success">这版分灶规则的回放结果已记录。</p>
      </Show>
    </section>
  );
}
