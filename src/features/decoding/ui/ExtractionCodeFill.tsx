import type { JSX } from "@solidjs/web";
import { pythonLanguage } from "@codemirror/lang-python";
import { classHighlighter, highlightTree } from "@lezer/highlight";
import { createMemo, createSignal, createUniqueId, For, onCleanup, Show } from "solid-js";
import { Hint } from "../../../shared/ui/Hint";
import { buildExtractionCode, EXTRACTION_CHANNELS } from "../domain/extractionCode.ts";
import "../../../shared/ui/pythonCode.css";

const AUTORUN_DELAY_MS = 180;
type ExtractionChannel = 0 | 1 | 2;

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

type CodeSegment =
  | { kind: "code"; start: number; end: number }
  | { kind: "slot"; start: number; end: number; value: string };

function segmentedCode(channel: ExtractionChannel): {
  source: string;
  segments: CodeSegment[];
} {
  const source = buildExtractionCode(channel);
  const match = /pixel\[(\d)\]/.exec(source);
  if (!match || match.index === undefined) {
    return { source, segments: [{ kind: "code", start: 0, end: source.length }] };
  }
  const valueStart = match.index + "pixel[".length;
  return {
    source,
    segments: [
      ...(valueStart > 0 ? [{ kind: "code" as const, start: 0, end: valueStart }] : []),
      {
        kind: "slot",
        start: valueStart,
        end: valueStart + match[1]!.length,
        value: match[1]!,
      },
      {
        kind: "code",
        start: valueStart + match[1]!.length,
        end: source.length,
      },
    ],
  };
}

export function ExtractionCodeFill(props: {
  channel: ExtractionChannel;
  running: boolean;
  onChange: (channel: ExtractionChannel) => void;
  onAutoRun: () => void;
}) {
  const groupId = createUniqueId();
  const [open, setOpen] = createSignal(false);
  let runTimer: ReturnType<typeof setTimeout> | null = null;
  const parsed = createMemo(() => segmentedCode(props.channel));
  const tree = createMemo(() => pythonLanguage.parser.parse(parsed().source));
  const selected = createMemo(
    () => EXTRACTION_CHANNELS.find((channel) => channel.index === props.channel) ?? null,
  );

  const clearRunTimer = () => {
    if (runTimer === null) return;
    clearTimeout(runTimer);
    runTimer = null;
  };
  onCleanup(clearRunTimer);

  const select = (channel: ExtractionChannel) => {
    if (channel === props.channel) {
      setOpen(false);
      return;
    }
    props.onChange(channel);
    setOpen(false);
    clearRunTimer();
    runTimer = setTimeout(() => {
      runTimer = null;
      props.onAutoRun();
    }, AUTORUN_DELAY_MS);
  };

  return (
    <section aria-label="第 5 关代码填空" class="decoding-block-editor decoding-extraction-code">
      <header class="decoding-block-editor__header">
        <span>把 X 光里看到的通道填进代码</span>
        <span aria-live="polite" class={props.running ? "is-running" : ""}>
          <Show when={props.running} fallback="改完插槽会自动运行">
            <span aria-hidden="true" class="decoding-code-slot__spinner" /> 正在提取…
          </Show>
        </span>
      </header>

      <pre aria-label="通道提取代码" class="python-code decoding-block-code">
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
                {(slot) => (
                  <Hint
                    aria-controls={`${groupId}-channel-options`}
                    aria-expanded={open() ? "true" : "false"}
                    aria-label="代码插槽 channel"
                    class="decoding-code-slot"
                    content="点击选择 R、G 或 B 通道"
                    onClick={() => setOpen(!open())}
                    type="button"
                  >
                    {slot().value}
                  </Hint>
                )}
              </Show>
            )}
          </For>
        </code>
      </pre>

      <Show
        when={open()}
        fallback={
          <p class="decoding-block-editor__cue">
            当前是{" "}
            <strong>
              {selected()?.label ?? "?"} · pixel[{props.channel}]
            </strong>
            。点上面的高亮数字，换成 X 光下真正浮出字形的通道。
          </p>
        }
      >
        <div
          aria-label="通道候选参数"
          class="decoding-block-options"
          id={`${groupId}-channel-options`}
          role="group"
        >
          <div class="decoding-block-options__label">
            <strong>选择通道</strong>
            <span>RGB 的索引从 0 开始</span>
          </div>
          <div class="decoding-block-options__chips">
            <For each={EXTRACTION_CHANNELS}>
              {(channel) => (
                <button
                  aria-label={`候选 ${channel.label}`}
                  aria-pressed={props.channel === channel.index ? "true" : "false"}
                  class="decoding-code-chip"
                  onClick={() => select(channel.index)}
                  type="button"
                >
                  {channel.label} · pixel[{channel.index}]
                </button>
              )}
            </For>
          </div>
        </div>
      </Show>
    </section>
  );
}
