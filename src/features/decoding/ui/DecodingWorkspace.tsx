import { Button } from "@ui-sdk/solid/button";
import { createEffect, createMemo, createSignal, For, lazy, Loading, Show } from "solid-js";
import { LabProgressTools } from "../../../shared/lab/LabPageShell";
import { Icon } from "../../../shared/ui/Icon";
import type { DecodingWorkspaceProps } from "../controller/viewModel.ts";
import { BytePanel } from "./BytePanel.tsx";
import { EvidenceBoard } from "./EvidenceBoard.tsx";
import { ForensicInstrument } from "./ForensicInstrument.tsx";
import { ForensicIntro } from "./ForensicIntro.tsx";
import "./decoding-workbench.css";

const PythonEditor = lazy(() =>
  import("../../../shared/ui/PythonEditor").then((module) => ({ default: module.PythonEditor })),
);

export function DecodingWorkspace(props: DecodingWorkspaceProps) {
  const [drawerOpen, setDrawerOpen] = createSignal(false);
  const [drawerTab, setDrawerTab] = createSignal<"code" | "notes">("notes");
  const [introStage, setIntroStage] = createSignal<number | null>(null);
  const [pulse, setPulse] = createSignal(false);
  const [hintOpen, setHintOpen] = createSignal(false);
  let pulseUsed = false;
  let instrument: HTMLDivElement | undefined;
  const stage = () => props.model.stage;
  const stageIndex = createMemo(() => stage()?.index);
  const extracting = createMemo(() => stageIndex() === 5 && Boolean(props.model.editor));
  const items = () => props.model.rail.core.map((entry) => entry.stage);
  const passed = () =>
    items()
      .filter((item) => item.passed)
      .map((item) => item.index);
  const next = () => props.model.judge?.nextStageIndex;
  const passedNow = () => props.model.judge?.outcome.passed ?? false;

  createEffect(stageIndex, (index) => {
    setIntroStage(index ?? null);
    setDrawerOpen(index === 6);
    setDrawerTab(index === 6 ? "code" : "notes");
    setHintOpen(false);
    setPulse(false);
  });
  createEffect(extracting, (enabled) => {
    if (enabled) {
      setDrawerOpen(true);
      setDrawerTab("code");
    }
  });
  createEffect(hintOpen, (open) => {
    if (!open) return;
    const timer = window.setTimeout(() => setHintOpen(false), 6500);
    return () => window.clearTimeout(timer);
  });

  const start = () => {
    setIntroStage(null);
    if (stage()?.index === 1 && !pulseUsed) {
      pulseUsed = true;
      setPulse(true);
    }
    queueMicrotask(() => instrument?.querySelector<HTMLElement>("button, input, select")?.focus());
  };

  return (
    <main aria-label="解码实验区" class="page-content decoding-workbench">
      <EvidenceBoard
        evidence={props.model.evidence}
        finalMessage={props.model.finalMessage}
        onSelect={props.actions.selectStage}
      />
      <div class={`decoding-bench-grid${drawerOpen() ? " decoding-drawer-open" : ""}`}>
        <nav aria-label="取证关卡" class="decoding-stage-rail">
          <span class="decoding-rail-label">E–01</span>
          <ol>
            <For each={items()}>
              {(item) => (
                <li>
                  <button
                    aria-current={item.active ? "step" : undefined}
                    aria-label={`第 ${item.index} 关 · ${item.title}`}
                    class={item.passed ? "decoding-rail-passed" : undefined}
                    disabled={!item.unlocked}
                    onClick={() => props.actions.selectStage(item.index)}
                    title={item.title}
                    type="button"
                  >
                    <span>{String(item.index).padStart(2, "0")}</span>
                    <Icon
                      name={item.passed ? "check" : item.unlocked ? "circle" : "lock"}
                      size={12}
                    />
                  </button>
                </li>
              )}
            </For>
          </ol>
          <Show when={props.resetControls}>{(reset) => <LabProgressTools {...reset()} />}</Show>
        </nav>
        <section aria-label="破译工作台" class="decoding-stage">
          <header class="decoding-stage-heading">
            <div>
              <p>证据盘 E–01 / 第 {String(stage()?.index ?? 1).padStart(2, "0")} 关</p>
              <h2>{stage()?.title ?? "正在读取证据盘…"}</h2>
            </div>
            <div class="decoding-heading-actions">
              <button
                aria-expanded={hintOpen() ? "true" : "false"}
                class="decoding-quiet-button"
                onClick={() => setHintOpen(!hintOpen())}
                type="button"
              >
                提示
              </button>
              <button
                aria-controls="decoding-tools"
                aria-expanded={drawerOpen() ? "true" : "false"}
                class="decoding-quiet-button"
                onClick={() => setDrawerOpen(!drawerOpen())}
                type="button"
              >
                <Icon name="panel-left" size={15} /> 工具
              </button>
            </div>
          </header>
          <Show when={hintOpen()}>
            <p class="decoding-hint" role="status">
              {stage()?.hint}
            </p>
          </Show>
          <Show when={props.model.payload}>{(payload) => <BytePanel payload={payload()} />}</Show>
          <div
            class={`decoding-instrument-host${pulse() ? " decoding-first-pulse" : ""}`}
            inert={introStage() !== null}
            onChange={() => setPulse(false)}
            onInput={() => setPulse(false)}
            onClick={() => setPulse(false)}
            ref={(el) => {
              instrument = el;
            }}
          >
            <Show keyed when={stage()?.index}>
              {(_) => <ForensicInstrument model={props.model} actions={props.actions} />}
            </Show>
          </div>
          <footer class="decoding-stage-footer">
            <div class="decoding-stage-status" aria-live="polite">
              <Show when={props.model.feedback.error}>
                {(error) => <p role="alert">{error()}</p>}
              </Show>
              <Show when={props.model.output?.runError}>
                {(error) => <p role="alert">{error()}</p>}
              </Show>
              <Show
                when={props.model.judge}
                fallback={
                  <p>{props.model.submission.blocker ?? "读法准备好了，把还原的证据交上来。"}</p>
                }
              >
                {(judge) => (
                  <p class={judge().outcome.passed ? "decoding-success" : "decoding-failure"}>
                    {judge().outcome.passed
                      ? `证据已钉入 · ${stage()?.takeaway ?? ""}`
                      : (judge().outcome.parts.find((part) => !part.ok)?.detail ??
                        "结果还没对齐，试着换一个读法。")}
                  </p>
                )}
              </Show>
              <Show when={passedNow() && next()}>
                <small>
                  {props.model.rail.core.find((item) => item.stage.index === next())?.stage.title} ·
                  继续追查下一份证据。
                </small>
              </Show>
            </div>
            <Show
              fallback={
                <Button
                  class="button button-primary"
                  disabled={
                    props.model.submission.submitting || props.model.submission.blocker !== null
                  }
                  onClick={() => void props.actions.submit()}
                  type="button"
                >
                  {props.model.submission.submitting ? "正在核对…" : "提交本关"}
                </Button>
              }
              when={passedNow() && next()}
            >
              <Button
                class="button button-primary"
                onClick={() => props.actions.selectStage(next()!)}
                type="button"
              >
                下一关 <Icon name="arrow-right" />
              </Button>
            </Show>
          </footer>
          <Show keyed when={introStage() !== null ? stage() : null}>
            {(currentStage) => <ForensicIntro stage={currentStage} onStart={start} />}
          </Show>
        </section>
        <Show when={drawerOpen()}>
          <aside aria-label="取证工具抽屉" class="decoding-tools" id="decoding-tools">
            <header>
              <div aria-label="工具内容" class="decoding-tool-tabs">
                <Show when={props.model.editor}>
                  <button
                    aria-pressed={drawerTab() === "code" ? "true" : "false"}
                    onClick={() => setDrawerTab("code")}
                    type="button"
                  >
                    代码
                  </button>
                </Show>
                <button
                  aria-pressed={drawerTab() === "notes" ? "true" : "false"}
                  onClick={() => setDrawerTab("notes")}
                  type="button"
                >
                  破案笔记
                </button>
              </div>
              <button
                aria-label="收起工具"
                class="decoding-quiet-button"
                onClick={() => setDrawerOpen(false)}
                type="button"
              >
                <Icon name="x" />
              </button>
            </header>
            <Show
              fallback={
                <div class="decoding-notes">
                  <p class="decoding-tool-label">E–01 / 已确认的线索</p>
                  <Show
                    when={passed().length > 0}
                    fallback={<p>先拨动读法。每还原一份证据，这里就会多一条线索。</p>}
                  >
                    <For each={props.model.evidence.filter((item) => item.passed)}>
                      {(item) => (
                        <article>
                          <strong>
                            {String(item.stageIndex).padStart(2, "0")} · {item.title}
                          </strong>
                          <p>{item.takeaway}</p>
                        </article>
                      )}
                    </For>
                  </Show>
                </div>
              }
              when={drawerTab() === "code" && props.model.editor}
            >
              <div class="decoding-code-tool">
                <p class="decoding-tool-label">
                  {stage()?.index === 6
                    ? "三张图，共用一个 decode(data)"
                    : "把手动找到的规律交给 Python"}
                </p>
                <Loading fallback={<p>正在打开编辑器…</p>}>
                  <PythonEditor
                    ariaLabel="Python 解码器"
                    height="100%"
                    onChange={props.actions.setCode}
                    value={props.model.editor?.source ?? ""}
                  />
                </Loading>
                <Button
                  class="button button-ghost"
                  disabled={props.model.editor?.running}
                  onClick={props.actions.run}
                  type="button"
                >
                  {props.model.editor?.running ? "解码中…" : "运行解码"}
                </Button>
              </div>
            </Show>
          </aside>
        </Show>
      </div>
    </main>
  );
}
