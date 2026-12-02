import { createMemo, For, Show } from "solid-js";
import { createTooltipController } from "@ui-sdk/solid/tooltip";
import { HintLayer, HintTrigger, type HintPayload } from "../../../shared/ui/Hint";
import type { DecodingFocus } from "./decodingFocus.ts";
import { focusContainsByte } from "./decodingFocus.ts";
import { byteBinary, byteHex, byteText, type ByteDetail } from "./byteDetail.ts";

const DEFAULT_COLUMNS = 16;

export type ByteRangeTone = "magic" | "offset" | "width" | "height" | "pixels" | "plain";

export type ByteRange = {
  start: number;
  end: number;
  label?: string;
  tone: ByteRangeTone;
};

export function ByteTable(props: {
  bytes: readonly number[];
  label: string;
  columns?: number;
  ranges?: readonly ByteRange[];
  focus?: DecodingFocus;
  onInspect?: (detail: ByteDetail) => void;
  onSelectByte?: (offset: number) => void;
  onSelectRange?: (tone: ByteRangeTone) => void;
}) {
  const hints = createTooltipController<HintPayload>();
  const columns = () => Math.min(24, Math.max(4, props.columns ?? DEFAULT_COLUMNS));
  const rowStarts = createMemo(() =>
    Array.from({ length: Math.ceil(props.bytes.length / columns()) }, (_, row) => row * columns()),
  );
  const rangeAt = (offset: number) =>
    props.ranges?.find((range) => offset >= range.start && offset < range.end);
  const hintFor = (byte: number, offset: number, range: ByteRange | undefined): HintPayload => ({
    title: `${range?.label ?? "字节"} · data[${offset}]`,
    body: (
      <dl class="ui-tooltip-byte__grid">
        <dt>DEC</dt>
        <dd>{byte}</dd>
        <dt>HEX</dt>
        <dd>0x{byteHex(byte)}</dd>
        <dt>BIN</dt>
        <dd>{byteBinary(byte)}</dd>
        <dt>CHAR</dt>
        <dd>{byteText(byte)}</dd>
      </dl>
    ),
    meta: range ? (range.label ?? range.tone) : undefined,
  });

  return (
    <>
      <table aria-label={props.label} class="decoding-byte-table decoding-byte-map">
        <thead>
          <tr>
            <th scope="col">行首</th>
            <For each={Array.from({ length: columns() }, (_, column) => column)}>
              {(column) => <th scope="col">+{column}</th>}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={rowStarts()}>
            {(start) => (
              <tr>
                <th scope="row">#{start}</th>
                <For each={props.bytes.slice(start, start + columns())}>
                  {(byte, column) => {
                    const offset = () => start + column();
                    const range = () => rangeAt(offset());
                    const focused = () => focusContainsByte(props.focus ?? null, offset());
                    const inspectable = () =>
                      Boolean(props.onInspect) ||
                      Boolean(props.onSelectByte) ||
                      (range()?.tone !== undefined && range()?.tone !== "plain");
                    const keyboardFocusable = () =>
                      Boolean(props.onSelectByte) ||
                      (range()?.tone !== undefined && range()?.tone !== "plain");
                    const classes = () =>
                      [range() ? `is-${range()!.tone}` : "", focused() ? "is-focus" : ""]
                        .filter(Boolean)
                        .join(" ");
                    const activate = () => {
                      props.onInspect?.({
                        value: byte,
                        offset: offset(),
                        label: range()?.label ?? "字节",
                      });
                      props.onSelectByte?.(offset());
                      if (range()) props.onSelectRange?.(range()!.tone);
                    };
                    return (
                      <td class={classes()}>
                        <Show
                          fallback={
                            <HintTrigger
                              as="span"
                              class="decoding-byte-map__value"
                              controller={hints}
                              payload={hintFor(byte, offset(), range())}
                              tabindex={-1}
                            >
                              {byte}
                            </HintTrigger>
                          }
                          when={inspectable()}
                        >
                          <HintTrigger
                            aria-label={`data[${offset()}]，字节值 ${byte}${
                              range() ? `，${range()!.label ?? range()!.tone}` : ""
                            }`}
                            class="decoding-byte-map__cell"
                            controller={hints}
                            onClick={activate}
                            onFocus={activate}
                            payload={hintFor(byte, offset(), range())}
                            tabindex={keyboardFocusable() ? undefined : -1}
                            type="button"
                          >
                            {byte}
                          </HintTrigger>
                        </Show>
                      </td>
                    );
                  }}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <HintLayer controller={hints} side="top" />
    </>
  );
}
