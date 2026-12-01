import { Button } from "@ui-sdk/solid/button";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/solid/dialog";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  lazy,
  Loading,
  onCleanup,
  Show,
} from "solid-js";
import { Icon } from "../../../shared/ui/Icon";
import type { DecodingWorkspaceProps } from "../controller/viewModel.ts";
import { buildExtractionCode, extractionChannelFromCode } from "../domain/extractionCode.ts";
import {
  buildRepairCode,
  defaultRepairSlotValues,
  repairSlotValuesFromCode,
  type RepairSlotId,
  type RepairSlotValues,
} from "../domain/repairCode.ts";
import { BytePanel } from "./BytePanel.tsx";
import { DecodingConsole } from "./DecodingConsole.tsx";
import type { DecodingFocus } from "./decodingFocus.ts";
import { DecodingStageSidebar } from "./DecodingStageSidebar.tsx";
import { ExtractionCodeFill } from "./ExtractionCodeFill.tsx";
import { ForensicInstrument } from "./ForensicInstrument.tsx";
import { ForensicIntro } from "./ForensicIntro.tsx";
import { RepairCodeBlocks } from "./RepairCodeBlocks.tsx";
import "./decoding-workbench.css";

const PythonEditor = lazy(() =>
  import("../../../shared/ui/PythonEditor").then((module) => ({ default: module.PythonEditor })),
);

const DRAWER_WIDTH_KEY = "computing-lab:decoding:drawer-width";
const SIDEBAR_KEY = "computing-lab:decoding:sidebar-collapsed";
const DRAWER_MIN_WIDTH = 360;
const DRAWER_MAX_WIDTH = 760;
const RESIZER_KEYBOARD_STEP = 24;
const REPAIR_INITIAL_RUN_DELAY_MS = 250;

function storedDrawerWidth(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const value = Number(window.sessionStorage.getItem(DRAWER_WIDTH_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function rememberDrawerWidth(width: number | null): void {
  if (typeof window === "undefined") return;
  try {
    if (width === null) window.sessionStorage.removeItem(DRAWER_WIDTH_KEY);
    else window.sessionStorage.setItem(DRAWER_WIDTH_KEY, String(Math.round(width)));
  } catch {
    // Storage can be unavailable in private/embedded contexts.
  }
}

function storedSidebarCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberSidebarCollapsed(collapsed: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : "0");
  } catch {
    // Storage can be unavailable in private/embedded contexts.
  }
}

export function DecodingWorkspace(props: DecodingWorkspaceProps) {
  const [drawerOpen, setDrawerOpen] = createSignal(false);
  const [drawerTab, setDrawerTab] = createSignal<"code" | "notes">("notes");
  const [introStage, setIntroStage] = createSignal<number | null>(null);
  const [pulse, setPulse] = createSignal(false);
  const [hintOpen, setHintOpen] = createSignal(false);
  const [drawerWidth, setDrawerWidth] = createSignal<number | null>(storedDrawerWidth());
  const [sidebarCollapsed, setSidebarCollapsed] = createSignal(storedSidebarCollapsed());
  const [focus, setFocus] = createSignal<DecodingFocus>(null);
  const [extractionChannel, setExtractionChannel] = createSignal<0 | 1 | 2>(0);
  const [repairMode, setRepairMode] = createSignal<"blocks" | "free">("blocks");
  const [repairSlots, setRepairSlots] = createSignal<RepairSlotValues>({
    ...defaultRepairSlotValues(),
  });
  const [viewportWidth, setViewportWidth] = createSignal(
    typeof window === "undefined" ? 1440 : window.innerWidth,
  );
  let pulseUsed = false;
  let instrument: HTMLDivElement | undefined;
  let extractionInitialized = false;
  let repairInitialized = false;
  let repairRunTimer: ReturnType<typeof setTimeout> | null = null;
  const stage = () => props.model.stage;
  const stageIndex = createMemo(() => stage()?.index);
  const extracting = createMemo(() => stageIndex() === 5 && Boolean(props.model.editor));
  const codeTabActive = createMemo(() => drawerTab() === "code" && Boolean(props.model.editor));
  const items = () => props.model.rail.core.map((entry) => entry.stage);
  const passed = () =>
    items()
      .filter((item) => item.passed)
      .map((item) => item.index);
  const caseComplete = createMemo(
    () => props.model.evidence.length === 6 && props.model.evidence.every((item) => item.passed),
  );
  const next = () => props.model.judge?.nextStageIndex;
  const passedNow = () => props.model.judge?.outcome.passed ?? false;
  const drawerMax = () =>
    Math.max(DRAWER_MIN_WIDTH, Math.min(DRAWER_MAX_WIDTH, viewportWidth() - 380));
  const clampDrawerWidth = (width: number) =>
    Math.round(Math.min(drawerMax(), Math.max(DRAWER_MIN_WIDTH, width)));
  const resolvedDrawerWidth = () =>
    clampDrawerWidth(drawerWidth() ?? viewportWidth() * (codeTabActive() ? 0.48 : 0.44));
  const narrowLayout = createMemo(() => viewportWidth() <= 1023);
  const overlaySidebar = createMemo(() => narrowLayout() && !sidebarCollapsed());
  const drawerPressure = createMemo(
    () => drawerOpen() && viewportWidth() - resolvedDrawerWidth() < 820,
  );
  const autoCollapseSidebar = createMemo(() => narrowLayout() || drawerPressure());

  const toggleSidebar = () => {
    const next = !sidebarCollapsed();
    setSidebarCollapsed(next);
    if (!autoCollapseSidebar()) rememberSidebarCollapsed(next);
  };

  const selectStage = (stageIndex: number) => {
    props.actions.selectStage(stageIndex);
    setDrawerOpen(false);
    if (narrowLayout()) setSidebarCollapsed(true);
  };

  const handleStageClick = () => {
    if (narrowLayout()) setSidebarCollapsed(true);
  };

  createEffect(
    () => overlaySidebar(),
    (overlay) => {
      if (!overlay) return;
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        setSidebarCollapsed(true);
      };
      window.addEventListener("keydown", onKeyDown);
      onCleanup(() => window.removeEventListener("keydown", onKeyDown));
    },
  );

  const setDrawerSize = (width: number, remember = true) => {
    const nextWidth = clampDrawerWidth(width);
    setDrawerWidth(nextWidth);
    if (remember) rememberDrawerWidth(nextWidth);
  };

  const clearRepairRunTimer = () => {
    if (repairRunTimer === null) return;
    clearTimeout(repairRunTimer);
    repairRunTimer = null;
  };

  const queueRepairRun = (delay = REPAIR_INITIAL_RUN_DELAY_MS) => {
    clearRepairRunTimer();
    repairRunTimer = setTimeout(() => {
      repairRunTimer = null;
      props.actions.run();
    }, delay);
  };

  createEffect(
    () => stageIndex() === 5 && Boolean(props.model.editor),
    (ready) => {
      if (!ready) {
        extractionInitialized = false;
        return;
      }
      if (extractionInitialized) return;
      extractionInitialized = true;
      const source = props.model.editor?.source ?? "";
      const channel = extractionChannelFromCode(source) ?? 0;
      setExtractionChannel(channel);
      const code = buildExtractionCode(channel);
      if (source !== code) props.actions.setCode(code);
    },
  );

  createEffect(
    () => stageIndex() === 6 && Boolean(props.model.editor),
    (ready) => {
      if (!ready) {
        repairInitialized = false;
        clearRepairRunTimer();
        return;
      }
      if (repairInitialized) return;
      repairInitialized = true;
      const source = props.model.editor?.source ?? "";
      const parsed = repairSlotValuesFromCode(source);
      const values = parsed ?? { ...defaultRepairSlotValues() };
      setRepairSlots(values);
      setRepairMode("blocks");
      const code = buildRepairCode(values);
      if (source !== code) props.actions.setCode(code);
      queueRepairRun();
    },
  );
  onCleanup(clearRepairRunTimer);

  const updateRepairSlot = (id: RepairSlotId, value: string) => {
    const next = { ...repairSlots(), [id]: value };
    setRepairSlots(next);
    props.actions.setCode(buildRepairCode(next));
  };

  const updateExtractionChannel = (channel: 0 | 1 | 2) => {
    setExtractionChannel(channel);
    props.actions.setCode(buildExtractionCode(channel));
  };

  const setFreeRepairMode = (free: boolean) => {
    clearRepairRunTimer();
    setRepairMode(free ? "free" : "blocks");
    if (free) return;
    props.actions.setCode(buildRepairCode(repairSlots()));
    queueRepairRun(180);
  };

  createEffect(stageIndex, (index) => {
    setIntroStage(index ?? null);
    setDrawerOpen(index === 6 && !narrowLayout());
    setDrawerTab(index === 6 ? "code" : "notes");
    setHintOpen(false);
    setPulse(false);
    setFocus(null);
  });
  createEffect(autoCollapseSidebar, (forced) => {
    setSidebarCollapsed(forced ? true : storedSidebarCollapsed());
  });
  createEffect(narrowLayout, (narrow) => {
    if (narrow) setDrawerOpen(false);
  });
  createEffect(extracting, (enabled) => {
    if (enabled && !narrowLayout()) {
      setDrawerOpen(true);
      setDrawerTab("code");
    }
  });
  createEffect(hintOpen, (open) => {
    if (!open) return;
    const timer = window.setTimeout(() => setHintOpen(false), 6500);
    return () => window.clearTimeout(timer);
  });
  createEffect(
    () => 0,
    () => {
      const onResize = () => {
        setViewportWidth(window.innerWidth);
        if (drawerWidth() !== null) setDrawerSize(drawerWidth()!, false);
      };
      window.addEventListener("resize", onResize);
      onCleanup(() => window.removeEventListener("resize", onResize));
    },
  );

  const beginResize = (event: PointerEvent) => {
    event.preventDefault();
    const onMove = (moveEvent: PointerEvent) => {
      setDrawerSize(window.innerWidth - moveEvent.clientX - 8);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      rememberDrawerWidth(drawerWidth());
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const resizeWithKeyboard = (event: KeyboardEvent) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setDrawerSize(resolvedDrawerWidth() + RESIZER_KEYBOARD_STEP);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setDrawerSize(resolvedDrawerWidth() - RESIZER_KEYBOARD_STEP);
    } else if (event.key === "Home") {
      event.preventDefault();
      setDrawerSize(DRAWER_MIN_WIDTH);
    } else if (event.key === "End") {
      event.preventDefault();
      setDrawerSize(drawerMax());
    }
  };

  const start = () => {
    setIntroStage(null);
    if (stage()?.index === 1 && !pulseUsed) {
      pulseUsed = true;
      setPulse(true);
    }
    queueMicrotask(() => instrument?.querySelector<HTMLElement>("button, input, select")?.focus());
  };

  const renderToolContents = () => (
    <>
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
        <div
          class={`decoding-code-tool${
            stageIndex() === 6
              ? " decoding-code-tool--blocks"
              : stageIndex() === 5
                ? " decoding-code-tool--extraction"
                : ""
          }`}
        >
          <div class="decoding-code-tool__heading">
            <p class="decoding-tool-label">
              {stageIndex() === 6
                ? repairMode() === "blocks"
                  ? "三张图，共用一个 decode(data)"
                  : "自由编辑 · 三张图共用一个 decode(data)"
                : stageIndex() === 5
                  ? "把 X 光里发现的通道填进真实 Python"
                  : "把手动找到的规律交给 Python"}
            </p>
            <Show when={stageIndex() === 6}>
              <label class="decoding-code-mode">
                <input
                  aria-label="自由编辑模式（可选）"
                  checked={repairMode() === "free"}
                  onChange={(event) => setFreeRepairMode(event.currentTarget.checked)}
                  role="switch"
                  type="checkbox"
                />
                <span>自由编辑模式（可选）</span>
              </label>
            </Show>
          </div>
          <Show when={stageIndex() === 5}>
            <ExtractionCodeFill
              channel={extractionChannel()}
              onChange={updateExtractionChannel}
              onAutoRun={props.actions.run}
              running={props.model.editor?.running ?? false}
            />
          </Show>
          <Show when={stageIndex() !== 5}>
            <Show
              when={stageIndex() === 6 && repairMode() === "blocks"}
              fallback={
                <>
                  <div class="decoding-editor-frame">
                    <Loading fallback={<p>正在打开编辑器…</p>}>
                      <PythonEditor
                        ariaLabel="Python 解码器"
                        height="100%"
                        onChange={props.actions.setCode}
                        value={props.model.editor?.source ?? ""}
                      />
                    </Loading>
                  </div>
                  <div class="decoding-run-row">
                    <Button
                      class="button button-ghost"
                      disabled={props.model.editor?.running}
                      onClick={props.actions.run}
                      type="button"
                    >
                      {props.model.editor?.running ? "解码中…" : "运行解码"}
                    </Button>
                    <span>
                      {stage()?.index === 6
                        ? "自由编辑后手动运行；结果会出现在下方"
                        : "运行结果会出现在下方"}
                    </span>
                  </div>
                </>
              }
            >
              <RepairCodeBlocks
                onChange={updateRepairSlot}
                onAutoRun={props.actions.run}
                running={props.model.editor?.running ?? false}
                values={repairSlots()}
              />
            </Show>
          </Show>
          <Show when={stageIndex() === 6}>
            <DecodingConsole model={props.model} />
          </Show>
        </div>
      </Show>
    </>
  );

  return (
    <main aria-label="解码实验区" class="page-content decoding-workbench">
      <div
        class={`decoding-bench-grid${drawerOpen() ? " decoding-drawer-open" : ""}${
          codeTabActive() ? " decoding-drawer-code" : ""
        }${sidebarCollapsed() ? " decoding-sidebar-collapsed" : ""}`}
        style={drawerWidth() === null ? undefined : `--decoding-drawer-width: ${drawerWidth()}px`}
      >
        <Show when={overlaySidebar()}>
          <button
            aria-label="关闭关卡栏"
            class="decoding-sidebar-backdrop"
            onClick={() => setSidebarCollapsed(true)}
            type="button"
          />
        </Show>
        <DecodingStageSidebar
          collapsed={sidebarCollapsed()}
          model={props.model}
          onSelect={selectStage}
          onToggle={toggleSidebar}
          resetControls={props.resetControls}
        />
        <section aria-label="破译工作台" class="decoding-stage" onClick={handleStageClick}>
          <header class="decoding-stage-heading">
            <div>
              <p>
                证据盘 E–01 / 第 {String(stage()?.index ?? 1).padStart(2, "0")} 关
                {(props.attempts ?? 0) > 1 ? ` · 已提交 ${props.attempts} 次` : ""}
              </p>
              <h2>{stage()?.title ?? "正在读取证据盘…"}</h2>
            </div>
            <div class="decoding-heading-actions">
              <button
                aria-expanded={hintOpen() ? "true" : "false"}
                class="decoding-quiet-button"
                onClick={() => {
                  const next = !hintOpen();
                  setHintOpen(next);
                  // One hint per stage, so the level is always 1. Recording on
                  // open (not on render) is what makes the count a help-seeking
                  // signal rather than a hint-existence signal.
                  if (next) props.onHintOpen?.(1);
                }}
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
          <div class="decoding-stage-body">
            <Show when={props.model.payload}>
              {(payload) => (
                <BytePanel
                  controls={props.model.controls}
                  focus={focus()}
                  onFillControl={(patch) => props.actions.setControls(patch)}
                  onFocus={setFocus}
                  payload={payload()}
                  stageIndex={stage()?.index}
                />
              )}
            </Show>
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
                {(_) => (
                  <ForensicInstrument
                    actions={props.actions}
                    focus={focus()}
                    model={props.model}
                    onFocus={setFocus}
                  />
                )}
              </Show>
            </div>
            <Show when={caseComplete() && sidebarCollapsed()}>
              <p aria-label="取证完成" class="decoding-case-closed-strip" role="status">
                <Icon name="check" size={13} />
                E–01 取证完成 · 最终情报：{props.model.finalMessage ?? "密文已还原"}
              </p>
            </Show>
          </div>
          <footer class="decoding-stage-footer">
            <div class="decoding-stage-status" aria-live="polite">
              <Show when={props.model.feedback.error}>
                {(error) => <p role="alert">{error()}</p>}
              </Show>
              <Show when={stage()?.index !== 6 && props.model.output?.runError}>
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
        <Show when={!narrowLayout()}>
          <Show when={drawerOpen()}>
            <div
              aria-label="调整代码面板宽度"
              aria-orientation="vertical"
              aria-valuemax={drawerMax()}
              aria-valuemin={DRAWER_MIN_WIDTH}
              aria-valuenow={resolvedDrawerWidth()}
              aria-valuetext={`右侧工具面板宽 ${resolvedDrawerWidth()} 像素`}
              class="decoding-resizer"
              onDblClick={() => {
                setDrawerWidth(null);
                rememberDrawerWidth(null);
              }}
              onKeyDown={resizeWithKeyboard}
              onPointerDown={beginResize}
              role="separator"
              tabindex="0"
              title="拖动调整宽度，双击恢复默认"
            >
              <span aria-hidden="true" />
            </div>
            <aside aria-label="取证工具抽屉" class="decoding-tools" id="decoding-tools">
              {renderToolContents()}
            </aside>
          </Show>
        </Show>
        <Show when={narrowLayout()}>
          <Dialog
            onOpenChange={(open) => setDrawerOpen(open)}
            open={drawerOpen()}
            presentation="sheet"
          >
            <DialogBackdrop class="decoding-sheet-backdrop" />
            <DialogContent aria-label="取证工具抽屉" class="decoding-sheet" id="decoding-tools">
              <aside class="decoding-tools decoding-tools--sheet">{renderToolContents()}</aside>
            </DialogContent>
          </Dialog>
        </Show>
      </div>
    </main>
  );
}
