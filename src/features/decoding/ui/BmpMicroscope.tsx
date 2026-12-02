import { createMemo, createSignal, For, Show } from "solid-js";
import { createTooltipController } from "@ui-sdk/solid/tooltip";
import { Hint, HintLayer, HintTrigger, type HintPayload } from "../../../shared/ui/Hint";
import { decodeBmp } from "../domain/bmp.ts";
import {
  bmpHeaderRanges,
  bmpPixelGroups,
  bmpStride,
  littleEndianFormula,
  readBmpHeader,
  type BmpHeaderReadout,
  type LittleEndianReadout,
} from "../domain/byteMicroscope.ts";
import type { DecodingControls } from "../domain/protocol.ts";
import { pixelFocus, rangeFocus } from "./decodingFocus.ts";
import { ByteTable, type ByteRangeTone } from "./ByteTable.tsx";
import type { MicroscopeViewProps } from "./microscopeView.ts";

type BmpField = "magic" | "offset" | "width" | "height";

const BMP_FIELD_LABEL: Record<BmpField, string> = {
  magic: "魔数 BM",
  offset: "像素起点 Offset",
  width: "宽度 Width",
  height: "有符号高度 Height",
};

function fieldTone(field: BmpField): ByteRangeTone {
  return field === "magic" ? "magic" : field;
}

function fieldRange(field: BmpField): { start: number; end: number } {
  if (field === "magic") return { start: 0, end: 2 };
  if (field === "offset") return { start: 10, end: 14 };
  if (field === "width") return { start: 18, end: 22 };
  return { start: 22, end: 26 };
}

function readoutFor(header: BmpHeaderReadout, field: BmpField): LittleEndianReadout | null {
  if (field === "offset") return header.pixelOffset;
  if (field === "width") return header.width;
  if (field === "height") return header.height;
  return null;
}

function FillButton(props: {
  field: BmpField;
  header: BmpHeaderReadout;
  onFillControl?: (patch: Partial<DecodingControls>) => void;
}) {
  return (
    <div class="decoding-field-bubble__actions">
      <Show when={props.field !== "magic"}>
        <button
          class="decoding-field-bubble__fill"
          onClick={() => {
            if (props.field === "offset") {
              props.onFillControl?.({ offset: props.header.pixelStart });
            } else if (props.field === "width") {
              props.onFillControl?.({ width: props.header.width.unsigned });
            } else {
              props.onFillControl?.({ bottomUp: props.header.height.signed > 0 });
            }
          }}
          type="button"
        >
          填入仪器
        </button>
      </Show>
      <button
        class="decoding-field-bubble__all"
        onClick={() =>
          props.onFillControl?.({
            offset: props.header.pixelStart,
            width: props.header.width.unsigned,
            bottomUp: props.header.height.signed > 0,
            channels: "bgr",
          })
        }
        type="button"
      >
        填入整套读法
      </button>
    </div>
  );
}

function FieldBubble(props: {
  field: BmpField;
  header: BmpHeaderReadout;
  onFillControl?: (patch: Partial<DecodingControls>) => void;
}) {
  const readout = () => readoutFor(props.header, props.field);
  return (
    <section aria-label={`${BMP_FIELD_LABEL[props.field]} 解码`} class="decoding-field-bubble">
      <div class="decoding-field-bubble__head">
        <strong>{BMP_FIELD_LABEL[props.field]}</strong>
        <span>
          {props.field === "magic"
            ? "data[0..1]"
            : `data[${fieldRange(props.field).start}..${fieldRange(props.field).end - 1}]`}
        </span>
      </div>
      <Show
        fallback={
          <p>
            开头两个字节是 ASCII 的 <code>66 77</code>，也就是字母 <code>BM</code>。它告诉解码器：
            “我是 BMP，不是随便一串数。”
          </p>
        }
        when={readout()}
      >
        {(value) => (
          <>
            <div class="decoding-field-bubble__bytes">
              <For each={value().steps}>
                {(step, index) => (
                  <Hint as="span" content={`第 ${index() + 1} 个字节`}>
                    <code>{step.byte}</code>
                    <small>×{step.multiplier}</small>
                  </Hint>
                )}
              </For>
            </div>
            <p class="decoding-field-bubble__formula">
              {littleEndianFormula(value())}{" "}
              <strong>= {props.field === "height" ? value().signed : value().unsigned}</strong>
            </p>
            <Show when={props.field === "height"}>
              <p>
                原始无符号值是 {value().unsigned}。最高字节让它变成有符号数：
                <strong>{value().signed}</strong>。
                {value().negative
                  ? " 负高度表示文件从上往下存行，解码时保持顺序。"
                  : " 正高度表示文件从下往上存行，解码时要翻转回来。"}
              </p>
            </Show>
            <FillButton
              field={props.field}
              header={props.header}
              onFillControl={props.onFillControl}
            />
          </>
        )}
      </Show>
    </section>
  );
}

export function BmpMicroscope(
  props: MicroscopeViewProps & {
    payload: { kind: "bmp"; bytes: number[]; width: number; height: number };
  },
) {
  const hints = createTooltipController<HintPayload>();
  const header = createMemo(() => readBmpHeader(props.payload.bytes));
  const ranges = createMemo(() => bmpHeaderRanges(props.payload.bytes));
  const [field, setField] = createSignal<BmpField | null>(null);
  const pixels = createMemo(() => decodeBmp(props.payload.bytes));
  const pixelGroups = createMemo(() =>
    bmpPixelGroups(
      props.payload.bytes,
      0,
      Math.max(1, Math.min(16, (pixels()[0]?.length ?? 8) * (pixels().length || 1))),
    ),
  );
  const visibleBytes = createMemo(() => props.payload.bytes.slice(0, 32));

  const chooseField = (tone: ByteRangeTone) => {
    if (tone === "magic" || tone === "offset" || tone === "width" || tone === "height") {
      setField(tone);
      const range = fieldRange(tone);
      props.onFocus?.(rangeFocus(range.start, range.end, BMP_FIELD_LABEL[tone]));
    }
  };

  const chooseByte = (offset: number) => {
    if (offset >= 0 && offset < 2) return chooseField("magic");
    if (offset >= 10 && offset < 14) return chooseField("offset");
    if (offset >= 18 && offset < 22) return chooseField("width");
    if (offset >= 22 && offset < 26) return chooseField("height");
    if (offset < header().pixelStart) return;
    const width = header().width.unsigned;
    const height = Math.abs(header().height.signed);
    const rel = offset - header().pixelStart;
    const storedRow = Math.floor(rel / bmpStride(width));
    const column = Math.floor((rel % bmpStride(width)) / 3);
    if (column < 0 || column >= width || storedRow >= height) return;
    const row = header().height.signed > 0 ? height - 1 - storedRow : storedRow;
    const pixelIndex = row * width + column;
    props.onFocus?.(
      pixelFocus(pixelIndex, `像素 x${column + 1} y${row + 1}`, {
        start: header().pixelStart + storedRow * bmpStride(width) + column * 3,
        end: header().pixelStart + storedRow * bmpStride(width) + column * 3 + 3,
      }),
    );
  };

  return (
    <div class="decoding-microscope decoding-microscope--bmp">
      <div class="decoding-microscope__summary">
        <span>BMP 文件头不是“随便填的”：每个字段都用 4 个字节从低到高拼出来</span>
        <span class="decoding-microscope__chip">
          像素起点 {header().pixelStart} · {header().width.unsigned} 宽 ·{" "}
          {header().height.signed > 0 ? "+" : ""}
          {header().height.signed} 高
        </span>
      </div>

      <div aria-label="BMP 文件头字段" class="decoding-field-grid">
        <For each={["magic", "offset", "width", "height"] as const}>
          {(item) => {
            const range = fieldRange(item);
            return (
              <button
                aria-expanded={field() === item ? "true" : "false"}
                class={`decoding-field-card is-${fieldTone(item)}`}
                onClick={() => {
                  setField(field() === item ? null : item);
                  props.onFocus?.(rangeFocus(range.start, range.end, BMP_FIELD_LABEL[item]));
                }}
                type="button"
              >
                <span>{BMP_FIELD_LABEL[item]}</span>
                <strong>
                  {item === "magic"
                    ? (header().signature ?? "??")
                    : item === "offset"
                      ? header().pixelStart
                      : item === "width"
                        ? header().width.unsigned
                        : header().height.signed}
                </strong>
                <small>
                  bytes[{range.start}..{range.end - 1}]
                </small>
              </button>
            );
          }}
        </For>
      </div>

      <Show when={field()}>
        {(active) => (
          <FieldBubble field={active()} header={header()} onFillControl={props.onFillControl} />
        )}
      </Show>

      <section aria-label="BMP 字节切片" class="decoding-probe-view">
        <div class="decoding-microscope__section-title">
          <strong>关键文件头 + 前 32 字节</strong>
          <span>悬停查看 HEX / BIN / 字符</span>
        </div>
        <ByteTable
          bytes={visibleBytes()}
          columns={16}
          focus={props.focus}
          label="BMP 字节"
          onInspect={props.onInspect}
          onSelectByte={chooseByte}
          onSelectRange={chooseField}
          ranges={ranges()}
        />
      </section>

      <section aria-label="BMP 像素色标" class="decoding-pixel-strip">
        <div class="decoding-microscope__section-title">
          <strong>像素区色标</strong>
          <span>每 3 字节一个像素 · 点击色块可联动画布</span>
        </div>
        <div class="decoding-pixel-strip__cells">
          <For each={pixelGroups()}>
            {(group) => (
              <HintTrigger
                aria-label={`像素 x${group.x + 1} y${group.y + 1}，RGB ${group.rgb.join(
                  ", ",
                )}，字节范围 ${group.offsets[0]} 到 ${group.offsets[2]}`}
                class={props.focus?.pixelIndex === group.pixelIndex ? "is-focus" : ""}
                onClick={() =>
                  props.onFocus?.(
                    pixelFocus(group.pixelIndex, `像素 x${group.x + 1} y${group.y + 1}`, {
                      start: group.offsets[0],
                      end: group.offsets[2] + 1,
                    }),
                  )
                }
                controller={hints}
                payload={{
                  title: `像素 (${group.x + 1}, ${group.y + 1})`,
                  body: `RGB(${group.rgb.join(", ")})`,
                  meta: `存储顺序 B ${group.stored[0]} · G ${group.stored[1]} · R ${group.stored[2]}`,
                }}
                type="button"
              >
                <span aria-hidden="true" style={{ background: `rgb(${group.rgb.join(",")})` }} />
                <small>
                  {group.x + 1},{group.y + 1}
                </small>
              </HintTrigger>
            )}
          </For>
        </div>
      </section>
      <HintLayer controller={hints} />
    </div>
  );
}
