import type { JSX } from "@solidjs/web";
import { pythonLanguage } from "@codemirror/lang-python";
import { classHighlighter, highlightTree } from "@lezer/highlight";
import { createMemo, createSignal, createUniqueId, For, onCleanup, Show } from "solid-js";
import { Hint } from "../../../shared/ui/Hint";
import {
  buildRepairCode,
  REPAIR_CODE_SLOTS,
  type RepairSlotDef,
  type RepairSlotId,
  type RepairSlotValues,
} from "../domain/repairCode.ts";
import "../../../shared/ui/pythonCode.css";

type CodeSegment =
  | { kind: "code"; start: number; end: number }
  | { kind: "slot"; start: number; end: number; slot: RepairSlotDef; value: string };

const AUTORUN_DELAY_MS = 180;

function highlightedRange(
  source: string,
  tree: ReturnType<typeof pythonLanguage.parser.parse>,
  from: number,
  to: number,
): JSX.Element[] {
  const nodes: JSX.Element[] = [];
  let cursor = from;
  highlightTree(
    tree,
    classHighlighter,
    (tokenFrom, tokenTo, classes) => {
      const start = Math.max(from, tokenFrom);
      const end = Math.min(to, tokenTo);
      if (end <= start) return;
      if (start > cursor) nodes.push(source.slice(cursor, start));
      nodes.push(<span class={classes}>{source.slice(start, end)}</span>);
      cursor = end;
    },
    from,
    to,
  );
  if (cursor < to) nodes.push(source.slice(cursor, to));
  return nodes;
}

function markerFor(id: RepairSlotId): { prefix: string; suffix: string } {
  switch (id) {
    case "offset":
      return { prefix: "    offset = ", suffix: "\n" };
    case "channels":
      return { prefix: "            row.append(", suffix: ")\n" };
    case "flip":
      return { prefix: "    if ", suffix: ":\n" };
  }
}

function segmentedCode(values: RepairSlotValues): { source: string; segments: CodeSegment[] } {
  const source = buildRepairCode(values);
  const segments: CodeSegment[] = [];
  let cursor = 0;
  for (const slot of REPAIR_CODE_SLOTS) {
    const value = values[slot.id];
    const marker = markerFor(slot.id);
    const start = source.indexOf(marker.prefix + value + marker.suffix, cursor);
    if (start < 0) continue;
    const valueStart = start + marker.prefix.length;
    if (valueStart > cursor) segments.push({ kind: "code", start: cursor, end: valueStart });
    segments.push({
      kind: "slot",
      start: valueStart,
      end: valueStart + value.length,
      slot,
      value,
    });
    cursor = valueStart + value.length;
  }
  if (cursor < source.length) segments.push({ kind: "code", start: cursor, end: source.length });
  return { source, segments };
}

export function RepairCodeBlocks(props: {
  values: RepairSlotValues;
  running: boolean;
  onChange: (id: RepairSlotId, value: string) => void;
  onAutoRun: () => void;
}) {
  const groupId = createUniqueId();
  const [activeSlot, setActiveSlot] = createSignal<RepairSlotId | null>(null);
  let runTimer: ReturnType<typeof setTimeout> | null = null;
  const parsed = createMemo(() => segmentedCode(props.values));
  const tree = createMemo(() => pythonLanguage.parser.parse(parsed().source));
  const activeDefinition = createMemo(
    () => REPAIR_CODE_SLOTS.find((slot) => slot.id === activeSlot()) ?? null,
  );

  const clearRunTimer = () => {
    if (runTimer === null) return;
    clearTimeout(runTimer);
    runTimer = null;
  };
  onCleanup(clearRunTimer);

  const select = (id: RepairSlotId, value: string) => {
    if (props.values[id] === value) return;
    props.onChange(id, value);
    clearRunTimer();
    runTimer = setTimeout(() => {
      runTimer = null;
      props.onAutoRun();
    }, AUTORUN_DELAY_MS);
  };

  return (
    <section aria-label="代码积木插槽" class="decoding-block-editor">
      <header class="decoding-block-editor__header">
        <span>点击高亮的 3 个插槽，切换参数</span>
        <span aria-live="polite" class={props.running ? "is-running" : ""}>
          <Show when={props.running} fallback="改动后自动运行">
            <span aria-hidden="true" class="decoding-code-slot__spinner" /> 正在运行…
          </Show>
        </span>
      </header>

      <pre aria-label="代码积木模板" class="python-code decoding-block-code">
        <code>
          <For each={parsed().segments}>
            {(segment) => (
              <Show
                when={segment.kind === "slot" ? segment : null}
                fallback={
                  <span>
                    {highlightedRange(parsed().source, tree(), segment.start, segment.end)}
                  </span>
                }
              >
                {(slotSegment) => (
                  <Hint
                    aria-controls={`${groupId}-${slotSegment().slot.id}-options`}
                    aria-expanded={activeSlot() === slotSegment().slot.id ? "true" : "false"}
                    aria-label={`代码插槽 ${slotSegment().slot.id}`}
                    class="decoding-code-slot"
                    content={`点击切换${slotSegment().slot.label}`}
                    onClick={() =>
                      setActiveSlot(
                        activeSlot() === slotSegment().slot.id ? null : slotSegment().slot.id,
                      )
                    }
                    type="button"
                  >
                    {slotSegment().value}
                  </Hint>
                )}
              </Show>
            )}
          </For>
        </code>
      </pre>

      <Show
        when={activeDefinition()}
        fallback={
          <p class="decoding-block-editor__cue">
            每个插槽只改一个规则。改对一个，左侧对应的猫图就会恢复。
          </p>
        }
      >
        {(slot) => (
          <div
            aria-label={`${slot().label}候选参数`}
            class="decoding-block-options"
            id={`${groupId}-${slot().id}-options`}
            role="group"
          >
            <div class="decoding-block-options__label">
              <strong>{slot().label}</strong>
              <span>选择一个参数填进代码</span>
            </div>
            <div class="decoding-block-options__chips">
              <For each={slot().options}>
                {(option) => (
                  <button
                    aria-label={`候选 ${option.value}`}
                    aria-pressed={props.values[slot().id] === option.value ? "true" : "false"}
                    class="decoding-code-chip"
                    onClick={() => select(slot().id, option.value)}
                    type="button"
                  >
                    {option.label ?? option.value}
                  </button>
                )}
              </For>
            </div>
          </div>
        )}
      </Show>
    </section>
  );
}
