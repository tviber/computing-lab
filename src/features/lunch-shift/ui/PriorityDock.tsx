import { Button } from "@ui-sdk/solid/button";
import { createSignal, For, Show } from "solid-js";
import { checkPriorityTable } from "../domain/priority.ts";
import { pickProbe, QUEUE_PROBES } from "../domain/queueProbes.ts";
import type { LunchTestSummary, QueueDraft } from "../domain/protocol.ts";
import { describeFullWidthPunctuation, friendlyRunError } from "../domain/runErrors.ts";
import { QUEUE_PASS } from "../domain/stages.ts";
import { CodeEditor } from "./CodeEditor.tsx";
import { runPriorityTable } from "./pyodideRunner.ts";
import "./automationDock.css";

export const QUEUE_STARTER = `def priority(urgent, wait, cook):
    # 返回的数越大越先做；一样大就先来先做
    # urgent: 是不是加急单（True / False）
    # wait: 已经等了几拍（0～30）
    # cook: 做完要几拍（1 或 3）
    score = 0
    if urgent:
        score = 0      # 加急单该给多少分？
    return score
`;

export type PriorityPrepared = {
  draft: QueueDraft;
  table: number[];
};

type ProbeRow = { id: string; title: string; passed: boolean; picked: number; answer: number };

export function PriorityDock(props: {
  draft: QueueDraft;
  submitting: boolean;
  result: LunchTestSummary | null;
  passed: boolean;
  onChange: (draft: QueueDraft) => void;
  onSubmit: () => void;
  onPrepared: (payload: PriorityPrepared) => void;
}) {
  const [running, setRunning] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [tableErrors, setTableErrors] = createSignal<string[]>([]);
  const [probes, setProbes] = createSignal<ProbeRow[] | null>(null);
  const [prepared, setPrepared] = createSignal(false);
  const [note, setNote] = createSignal(
    "运行后，舞台上的两口灶会按这版 priority 的返回值挑下一位。",
  );

  const source = () => (props.draft.code.trim() ? props.draft.code : QUEUE_STARTER);
  const judged = () => (props.result?.kind === "queue" ? props.result : null);
  const shownProbes = () => probes() ?? judged()?.probes ?? null;
  const correctCount = () => shownProbes()?.filter((probe) => probe.passed).length ?? null;

  const run = async () => {
    setRunning(true);
    setError(null);
    setTableErrors([]);
    try {
      const code = source();
      const punct = describeFullWidthPunctuation(code);
      if (punct) throw new Error(punct);
      const check = checkPriorityTable(await runPriorityTable(code));
      const table = check.table;
      if (table === null) {
        setTableErrors(check.errors);
        return;
      }
      const draft: QueueDraft = { code, priority: table };
      const rows = QUEUE_PROBES.map((probe) => {
        const picked = pickProbe(table, probe);
        return {
          id: probe.id,
          title: probe.title,
          passed: picked === probe.answer,
          picked,
          answer: probe.answer,
        };
      });
      setProbes(rows);
      setPrepared(true);
      setNote("排单规则已接入舞台：对比两口灶每次先挑谁。");
      props.onChange(draft);
      props.onPrepared({ draft, table });
    } catch (runError) {
      setError(friendlyRunError(runError instanceof Error ? runError.message : String(runError)));
    } finally {
      setRunning(false);
    }
  };

  return (
    <section class="lunch-dock" aria-label="自动排单规则">
      <header class="lunch-dock-head">
        <div>
          <p class="eyebrow">第 3 关 · 自动排单机</p>
          <h2>让规则接管两口灶</h2>
        </div>
        <span class={`lunch-dock-state${prepared() ? " is-ready" : ""}`}>
          {prepared() ? "已接入舞台" : "等待运行"}
        </span>
      </header>

      <p class="lunch-dock-copy">
        前台继续沿用第 2 关的 <code>need_confirm</code> 自动接单。每次有灶空出来，舞台都会调用一次{" "}
        <code>priority(urgent, wait, cook)</code>。
        返回值最大的小票先下锅；一样大时仍按先来后到。舞台把等待时间压到 0～30 的刻度，长菜映射为{" "}
        <code>cook=3</code>。
      </p>

      <p class="eyebrow">你写的排单规则</p>
      <CodeEditor
        ariaLabel="priority 函数代码"
        disabled={running()}
        onChange={(code) => {
          setPrepared(false);
          setProbes(null);
          setNote("规则已修改，重新运行后舞台会换用新的排单。");
          props.onChange({ code, priority: null });
        }}
        value={source()}
      />

      <div class="lunch-dock-actions">
        <Button
          class="button button-secondary"
          disabled={running()}
          onClick={() => void run()}
          type="button"
        >
          {running() ? "运行排单中…" : "运行并同步到舞台"}
        </Button>
        <Button
          class="button button-primary"
          disabled={props.submitting || props.draft.priority === null}
          onClick={() => props.onSubmit()}
          type="button"
        >
          {props.submitting ? "判定中…" : "提交这版排单规则"}
        </Button>
        <span class="lunch-dock-note">过关线：12 个排队瞬间至少答对 {QUEUE_PASS} 个。</span>
      </div>

      <Show when={error()}>
        {(message) => (
          <p class="test-error" role="alert">
            {message()}
          </p>
        )}
      </Show>
      <Show when={tableErrors().length > 0}>
        <ul class="test-error" role="alert">
          <For each={tableErrors()}>{(message) => <li>{message}</li>}</For>
        </ul>
      </Show>
      <p class="lunch-dock-note" role="status">
        {note()}
      </p>

      <Show when={correctCount() !== null}>
        <div class="lunch-dock-metrics" role="status">
          <span>
            <strong>
              {correctCount()} / {QUEUE_PROBES.length}
            </strong>
            排队瞬间
          </span>
          <span>
            <strong>{props.passed ? "已过关" : "未过关"}</strong>
            记录成绩
          </span>
        </div>
        <details class="lunch-dock-details">
          <summary>查看 12 个排队瞬间</summary>
          <ul>
            <For each={shownProbes() ?? []}>
              {(probe) => (
                <li class={probe.passed ? "is-pass" : "is-fail"}>
                  <span>{probe.title}</span>
                  <b>{probe.passed ? "选对" : `选 ${probe.picked + 1}，应 ${probe.answer + 1}`}</b>
                </li>
              )}
            </For>
          </ul>
        </details>
      </Show>
    </section>
  );
}
