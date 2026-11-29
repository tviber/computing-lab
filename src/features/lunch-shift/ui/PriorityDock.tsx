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
    # 返回一个分数：分数越高越先做；同分就按先来后到
    # urgent：是不是加急单（True / False）
    # wait：等待进度 0～30（0 是刚到，30 是快超时）
    # cook：只分短菜 1、长菜 3（不是秒数）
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
  onPrepared?: (payload: PriorityPrepared) => void;
}) {
  const [running, setRunning] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [tableErrors, setTableErrors] = createSignal<string[]>([]);
  const [probes, setProbes] = createSignal<ProbeRow[] | null>(null);
  const [prepared, setPrepared] = createSignal(false);
  const [note, setNote] = createSignal("运行后，灶一空，舞台就会按这版分数挑下一张。");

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
      setNote("这版规则已生效。看看灶一空时先挑谁。");
      props.onChange(draft);
      props.onPrepared?.({ draft, table });
    } catch (runError) {
      setError(friendlyRunError(runError instanceof Error ? runError.message : String(runError)));
    } finally {
      setRunning(false);
    }
  };

  return (
    <section class="lunch-dock" aria-label="排单规则">
      <header class="lunch-dock-head">
        <div>
          <p class="eyebrow">第 3 关 · 先做谁</p>
          <h2>让最等不起的先下锅</h2>
        </div>
        <span class={`lunch-dock-state${prepared() ? " is-ready" : ""}`}>
          {prepared() ? "规则已生效" : "还没运行"}
        </span>
      </header>

      <p class="lunch-dock-copy lunch-dock-goal">
        灶一空，就看哪张小票分数最高。分数越高，越先下锅。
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
              <code>wait</code>
            </td>
            <td>等待进度 0～30：0 是刚到，30 是快超时</td>
          </tr>
          <tr>
            <td>
              <code>cook</code>
            </td>
            <td>练习里只分短菜 1、长菜 3（不是秒数）</td>
          </tr>
        </tbody>
      </table>
      <p class="lunch-dock-copy lunch-dock-returnref">
        <strong>返回一个分数：</strong>分数越高越先做；同分就按先来后到。
      </p>
      <p class="lunch-dock-copy lunch-dock-example">
        举个例子：普通单的等待进度已经到 14，加急单刚到 1。先做普通单。
      </p>

      <p class="eyebrow">你的 priority 函数</p>
      <CodeEditor
        ariaLabel="priority 函数代码"
        disabled={running()}
        onChange={(code) => {
          setPrepared(false);
          setProbes(null);
          setNote("规则改过了，重新运行才会生效。");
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
          {running() ? "正在运行…" : "运行这版规则"}
        </Button>
        <Button
          class="button button-primary"
          disabled={props.submitting || props.draft.priority === null}
          onClick={() => props.onSubmit()}
          type="button"
        >
          {props.submitting ? "正在提交…" : "提交判题"}
        </Button>
        <span class="lunch-dock-note">12 个排队小场景，选对 {QUEUE_PASS} 个就过关。</span>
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
            排队小场景答对
          </span>
          <span>
            <strong>{props.passed ? "已过关" : "还没过关"}</strong>
            成绩
          </span>
        </div>
        <details class="lunch-dock-details">
          <summary>看看这 12 个排队小场景</summary>
          <ul>
            <For each={shownProbes() ?? []}>
              {(probe) => (
                <li class={probe.passed ? "is-pass" : "is-fail"}>
                  <span>{probe.title}</span>
                  <b>
                    {probe.passed
                      ? "选对"
                      : `你选第 ${probe.picked + 1} 张，正确是第 ${probe.answer + 1} 张`}
                  </b>
                </li>
              )}
            </For>
          </ul>
        </details>
      </Show>
    </section>
  );
}
