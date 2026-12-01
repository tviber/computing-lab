import { Button } from "@ui-sdk/solid/button";
import { createSignal, For, Show } from "solid-js";
import { checkPriorityTable } from "../domain/priority.ts";
import { pickProbe, QUEUE_PROBES } from "../domain/queueProbes.ts";
import type { LunchTestSummary, QueueDraft } from "../domain/protocol.ts";
import { describeFullWidthPunctuation, friendlyRunError } from "../domain/runErrors.ts";
import { QUEUE_PASS } from "../domain/stages.ts";
import { CodeEditor } from "./CodeEditor.tsx";
import { runPriorityTable } from "./pyodideRunner.ts";
import { TouchCodeChips } from "./TouchCodeChips.tsx";
import "./automationDock.css";

export const QUEUE_STARTER = `def priority(urgent, wait, cook):
    # 返回分数。分高的先做；同分就谁先来谁先做
    # urgent：True 是加急，False 是普通
    # wait：0 是刚到，30 是快超时
    # cook：1 是短菜，3 是长菜，不是秒数
    score = 0
    if urgent:
        score = 0      # 加急给几分？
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
  const [note, setNote] = createSignal("跑起来以后，灶一空，舞台就按这版分数挑下一张。");
  const [insertRequest, setInsertRequest] = createSignal<{
    text: string;
    nonce: number;
  } | null>(null);
  let insertNonce = 0;
  const insert = (text: string) => {
    insertNonce += 1;
    setInsertRequest({ text: `${text}\n`, nonce: insertNonce });
  };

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
      setNote("这版规则能用了。看看灶一空时先挑谁。");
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
          {prepared() ? "这版规则能用了" : "还没跑"}
        </span>
      </header>

      <p class="lunch-dock-copy lunch-dock-goal">灶一空，就看哪张小票分最高。分高的先下锅。</p>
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
              <code>wait</code>
            </td>
            <td>0 是刚到，30 是快超时</td>
          </tr>
          <tr>
            <td>
              <code>cook</code>
            </td>
            <td>1 是短菜，3 是长菜，不是秒数</td>
          </tr>
        </tbody>
      </table>
      <p class="lunch-dock-copy lunch-dock-returnref">
        <strong>返回分数：</strong>分高的先做；同分就按先来后到。
      </p>
      <p class="lunch-dock-copy lunch-dock-example">
        比如，普通单已经等到 14，加急单刚到 1。按“加急加 1、wait 过 10 再加
        1”，两张同分，先来的普通单先做。
      </p>

      <p class="eyebrow">你的 priority 函数</p>
      <TouchCodeChips
        items={[
          "if urgent:",
          "if wait >= 10:",
          "if cook <= 3:",
          "return 10",
          "return 100",
          "return 0",
        ]}
        label="排单规则快捷插入"
        onInsert={insert}
      />
      <CodeEditor
        ariaLabel="priority 函数代码"
        disabled={running()}
        insertRequest={insertRequest()}
        onChange={(code) => {
          setPrepared(false);
          setProbes(null);
          setNote("改过规则了，重新跑一遍才会用新的。");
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
        <span class="lunch-dock-note">12 个场景，选对 {QUEUE_PASS} 个就过关。</span>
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
            场景答对
          </span>
          <span>
            <strong>{props.passed ? "过了" : "还没过"}</strong>
            这一关
          </span>
        </div>
        <details class="lunch-dock-details">
          <summary>看看这 12 个场景</summary>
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
