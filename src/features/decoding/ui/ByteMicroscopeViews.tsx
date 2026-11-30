import { createMemo, createSignal, For, Show } from "solid-js";
import { decodeBmp } from "../domain/bmp.ts";
import {
  bmpHeaderRanges,
  bmpPixelGroups,
  bmpStride,
  bitStreamView,
  codeByteRows,
  cribRows,
  isPrintableAscii,
  littleEndianFormula,
  lsbByteForPixels,
  readBmpHeader,
  readLittleEndian32,
  type BmpHeaderReadout,
  type LittleEndianReadout,
} from "../domain/byteMicroscope.ts";
import { fileFingerprint, type FingerprintProbe } from "../domain/fileFingerprint.ts";
import type { DecodingControls, LabFile, LabPayload, RepairSampleId } from "../domain/protocol.ts";
import type { DecodingFocus } from "./decodingFocus.ts";
import { focusContainsByte, pixelFocus, rangeFocus } from "./decodingFocus.ts";
import { ByteTable, type ByteRangeTone } from "./ByteTable.tsx";

export type MicroscopeViewProps = {
  payload: LabPayload;
  stageIndex: number;
  controls: DecodingControls;
  focus?: DecodingFocus;
  onFocus?: (focus: DecodingFocus) => void;
  onFillControl?: (patch: Partial<DecodingControls>) => void;
};

const CHANNEL_INDEX = { r: 0, g: 1, b: 2 } as const;
const STORED_CHANNEL_INDEX = { b: 0, g: 1, r: 2 } as const;
const REPAIR_NAMES: Record<RepairSampleId, string> = {
  offset: "像素起点猫",
  channels: "颜色通道猫",
  height: "行序猫",
};

function byteText(code: number): string {
  return code >= 32 && code <= 126 ? String.fromCharCode(code) : "·";
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function binary(value: number): string {
  return (value & 0xff).toString(2).padStart(8, "0");
}

export function CodesMicroscope(
  props: MicroscopeViewProps & { payload: { kind: "codes"; codes: number[] } },
) {
  const rows = createMemo(() => codeByteRows(props.payload.codes, props.controls, 24));
  const crib = createMemo(() => cribRows(props.payload.codes, props.controls));
  const effectiveShift = () => props.controls.shift + (props.controls.table === "shifted" ? 1 : 0);
  const inUpperZone = (code: number) => code >= 65 && code <= 90;
  const inSpaceZone = (code: number) => code === 32;

  return (
    <div class="decoding-microscope decoding-microscope--codes">
      <div class="decoding-microscope__summary">
        <span>
          前 3 个字节被高亮：线索说这段暗号以 <strong>LAB</strong> 开头
        </span>
        <span class="decoding-microscope__chip">
          当前偏移 {effectiveShift() > 0 ? "+" : ""}
          {effectiveShift()}
        </span>
      </div>

      <section aria-label="前 3 个字节的换算" class="decoding-crib-strip">
        <For each={crib()}>
          {(row, index) => (
            <article class={row.printable ? "is-readable" : "is-garbage"}>
              <span class="decoding-crib-strip__label">字节 {index() + 1}</span>
              <div class="decoding-crib-strip__math">
                <code>{row.raw}</code>
                <span aria-hidden="true">→</span>
                <code>
                  {effectiveShift() >= 0 ? "+" : ""}
                  {effectiveShift()}
                </code>
                <span aria-hidden="true">→</span>
                <code>{row.shifted}</code>
              </div>
              <strong aria-label={`解出字符 ${row.char}`}>
                {row.char}
                <small>{row.space ? "空格" : row.printable ? "ASCII" : "不可读"}</small>
              </strong>
            </article>
          )}
        </For>
      </section>

      <div aria-label="ASCII 关注区间" class="decoding-ascii-ruler">
        <div class="decoding-ascii-ruler__bar" role="img" aria-label="ASCII 可视字符 32 到 126">
          <span class="is-space">32 空格</span>
          <span class="is-upper">65–90 A–Z</span>
          <span class="is-lower">97–122 a–z</span>
          <span class="is-rest">其余可见符号</span>
        </div>
        <div class="decoding-ascii-ruler__markers" aria-live="polite">
          <For each={crib()}>
            {(row, index) => (
              <span
                class={
                  inSpaceZone(row.shifted)
                    ? "is-space"
                    : inUpperZone(row.shifted)
                      ? "is-upper"
                      : row.printable
                        ? "is-visible"
                        : "is-garbage"
                }
              >
                {index() + 1}: {row.shifted}
                {row.space ? " 空格" : row.printable ? ` ${row.char}` : " 不可读"}
              </span>
            )}
          </For>
        </div>
      </div>

      <section aria-label="密码纸字节切片" class="decoding-code-strip">
        <div class="decoding-microscope__section-title">
          <strong>整串字节</strong>
          <span>前 24 个 · 共 {props.payload.codes.length} 个</span>
        </div>
        <div class="decoding-code-strip__cells">
          <For each={rows()}>
            {(row) => (
              <button
                aria-label={`第 ${row.index + 1} 个字节 ${row.raw}，当前解出 ${row.shifted} ${
                  row.printable ? row.char : "不可读"
                }`}
                class={
                  row.index < 3 || focusContainsByte(props.focus ?? null, row.index)
                    ? "is-focus"
                    : inSpaceZone(row.shifted)
                      ? "is-space"
                      : inUpperZone(row.shifted)
                        ? "is-upper"
                        : ""
                }
                onClick={() =>
                  props.onFocus?.(
                    rangeFocus(row.index, row.index + 1, `第 ${row.index + 1} 个字节`),
                  )
                }
                title={`${row.raw} → ${row.shifted} → ${row.char}`}
                type="button"
              >
                <span>{row.raw}</span>
                <strong>{row.char}</strong>
                <small>{row.shifted}</small>
              </button>
            )}
          </For>
        </div>
      </section>
    </div>
  );
}

export function BitsMicroscope(
  props: MicroscopeViewProps & { payload: { kind: "bits"; groups: string[] } },
) {
  const view = createMemo(() => bitStreamView(props.payload, props.controls));
  const printableCount = createMemo(() => view().groups.filter((group) => group.printable).length);
  const spaceCount = createMemo(() => view().groups.filter((group) => group.space).length);

  return (
    <div class="decoding-microscope decoding-microscope--bits">
      <div class="decoding-microscope__summary">
        <span>
          每 <strong>{props.controls.groupSize}</strong> 位切一组 ·{" "}
          {props.controls.bitOrder === "msb" ? "高位先读" : "低位先读"}
        </span>
        <span class="decoding-microscope__chip">
          跳过 {props.controls.bitOffset} 位 · 可读 {printableCount()} 组 · 空格 {spaceCount()}
        </span>
      </div>

      <div class="decoding-bit-ruler" aria-label="位流切分">
        <Show when={view().skipped.length > 0}>
          <div class="decoding-bit-ruler__skipped">
            <span>前导噪声（已跳过）</span>
            <div aria-label="被跳过的位" class="decoding-bit-ruler__bits is-skipped">
              <For each={[...view().skipped]}>
                {(bit, index) => <span title={`位 ${index()} = ${bit}`}>{bit}</span>}
              </For>
            </div>
          </div>
        </Show>
        <div class="decoding-bit-ruler__head">
          <span>从第 {props.controls.bitOffset} 位开始</span>
          <span>每组 {props.controls.groupSize} 位</span>
        </div>
      </div>

      <ol aria-label="按当前边界切分的字节组" class="decoding-bit-groups">
        <For each={view().groups}>
          {(group) => (
            <li
              aria-label={`第 ${group.index + 1} 组，二进制 ${group.orderedBits}，十进制 ${group.value}，字符 ${group.char}`}
              class={group.space ? "is-space" : group.printable ? "is-printable" : "is-noise"}
              title={`位 ${group.startBit}–${group.endBit - 1} · 十进制 ${group.value} · ${
                group.printable ? `字符 ${group.char}` : "非可见字符"
              }`}
            >
              <span class="decoding-bit-groups__index">
                {String(group.index + 1).padStart(2, "0")}
              </span>
              <span aria-hidden="true" class="decoding-bit-groups__bits">
                <For each={[...group.orderedBits]}>
                  {(bit) => <span class={bit === "1" ? "is-one" : "is-zero"}>{bit}</span>}
                </For>
              </span>
              <span class="decoding-bit-groups__value">
                <strong>{group.value}</strong>
                <small>{group.space ? "空格" : group.printable ? group.char : "·"}</small>
              </span>
            </li>
          )}
        </For>
      </ol>
      <p class="decoding-microscope__note">
        当分组刚好落在 32（空格）时，整句话就会“突然读得通”。先调起始位，再试 5/6/7/8 位宽。
      </p>
    </div>
  );
}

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
                  <span title={`第 ${index() + 1} 个字节`}>
                    <code>{step.byte}</code>
                    <small>×{step.multiplier}</small>
                  </span>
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
  const header = createMemo(() => readBmpHeader(props.payload.bytes));
  const ranges = createMemo(() => bmpHeaderRanges(props.payload.bytes));
  const [field, setField] = createSignal<BmpField | null>(null);
  const pixels = createMemo(() => decodeBmp(props.payload.bytes));
  const pixelGroups = createMemo(() =>
    bmpPixelGroups(
      props.payload.bytes,
      0,
      Math.max(1, Math.min(64, (pixels()[0]?.length ?? 8) * (pixels().length || 1))),
    ),
  );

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

      <div aria-label="BMP 字节区块图例" class="decoding-range-legend">
        <For each={ranges()}>
          {(range) => (
            <button
              class={`is-${range.tone}`}
              onClick={() => chooseField(range.tone)}
              type="button"
            >
              <span aria-hidden="true" />
              {range.label} · {range.start}–{range.end - 1}
            </button>
          )}
        </For>
      </div>

      <ByteTable
        bytes={props.payload.bytes}
        columns={16}
        focus={props.focus}
        label="BMP 字节"
        onSelectByte={chooseByte}
        onSelectRange={chooseField}
        ranges={ranges()}
      />

      <section aria-label="BMP 像素色标" class="decoding-pixel-strip">
        <div class="decoding-microscope__section-title">
          <strong>像素区色标</strong>
          <span>每 3 字节一个像素 · 点击色块可联动画布</span>
        </div>
        <div class="decoding-pixel-strip__cells">
          <For each={pixelGroups()}>
            {(group) => (
              <button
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
                title={`B ${group.stored[0]} · G ${group.stored[1]} · R ${group.stored[2]}`}
                type="button"
              >
                <span aria-hidden="true" style={{ background: `rgb(${group.rgb.join(",")})` }} />
                <small>
                  {group.x + 1},{group.y + 1}
                </small>
              </button>
            )}
          </For>
        </div>
      </section>
    </div>
  );
}

const PROBES: { id: FingerprintProbe; label: string; note: string }[] = [
  { id: "ascii", label: "ASCII 区间", note: "看可见字符与空格落在哪里" },
  { id: "rgb", label: "RGB 色块", note: "每 3 字节并成一个像素色块" },
  { id: "wave", label: "波形采样", note: "看数值是否围绕 128 平滑摆动" },
];

function fileMeta(file: LabFile): string {
  return `${file.bytes.length.toLocaleString("en-US")} 字节`;
}

export function FilesMicroscope(
  props: MicroscopeViewProps & { payload: { kind: "files"; files: LabFile[] } },
) {
  const [localSelected, setLocalSelected] = createSignal(0);
  const [probe, setProbe] = createSignal<FingerprintProbe>("ascii");
  const selected = () => props.focus?.sampleIndex ?? localSelected();
  const file = createMemo(() => props.payload.files[selected()] ?? props.payload.files[0]);
  const fingerprint = createMemo(() => (file() ? fileFingerprint(file().bytes) : null));
  const slice = createMemo(() => file()?.bytes.slice(0, 128) ?? []);
  const spaces = createMemo(() => slice().filter((byte) => byte === 32).length);

  return (
    <div class="decoding-microscope decoding-microscope--files">
      <div class="decoding-microscope__summary">
        <span>先凭字节指纹贴标签；这里不会替你下结论</span>
        <span class="decoding-microscope__chip">只看前 128 字节，不摊开整份文件</span>
      </div>

      <div aria-label="选择指纹文件" class="decoding-file-tabs">
        <For each={props.payload.files}>
          {(item, index) => (
            <button
              aria-pressed={selected() === index() ? "true" : "false"}
              onClick={() => {
                setLocalSelected(index());
                props.onFocus?.(
                  rangeFocus(0, Math.min(128, item.bytes.length), item.id, {
                    sampleIndex: index(),
                  }),
                );
              }}
              type="button"
            >
              <span>{item.id}</span>
              <strong>{fileMeta(item)}</strong>
              <small>{item.meta}</small>
            </button>
          )}
        </For>
      </div>

      <Show when={fingerprint()}>
        {(fp) => (
          <>
            <div class="decoding-fingerprint-meta">
              <span>
                <small>字节长度</small>
                <strong>{fp().length.toLocaleString("en-US")}</strong>
              </span>
              <span>
                <small>不同字节</small>
                <strong>{fp().uniqueBytes}</strong>
              </span>
              <span>
                <small>128 字节里的空格</small>
                <strong>{spaces()}</strong>
              </span>
              <span>
                <small>围绕 128 的平滑度</small>
                <strong>{percent(fp().smoothness)}</strong>
              </span>
            </div>

            <div aria-label="字节指纹探针" class="decoding-probe-tabs">
              <For each={PROBES}>
                {(item) => (
                  <button
                    aria-pressed={probe() === item.id ? "true" : "false"}
                    onClick={() => setProbe(item.id)}
                    type="button"
                  >
                    <strong>{item.label}</strong>
                    <small>{item.note}</small>
                  </button>
                )}
              </For>
            </div>

            <Show when={probe() === "ascii"}>
              <section aria-label="ASCII 区间视角" class="decoding-probe-view">
                <div class="decoding-microscope__section-title">
                  <strong>ASCII 区间视角</strong>
                  <span>32–122 高亮 · 32 是空格</span>
                </div>
                <div class="decoding-ascii-slice">
                  <For each={slice()}>
                    {(byte, index) => (
                      <span
                        aria-label={`第 ${index() + 1} 个字节 ${byte}${
                          isPrintableAscii(byte) ? `，字符 ${byteText(byte)}` : ""
                        }`}
                        class={
                          byte === 32
                            ? "is-space"
                            : byte >= 32 && byte <= 122
                              ? "is-printable"
                              : "is-binary"
                        }
                        title={`${byte} · ${byteText(byte)}`}
                      >
                        <code>{byte}</code>
                        <small>{byteText(byte)}</small>
                      </span>
                    )}
                  </For>
                </div>
                <p class="decoding-microscope__note">
                  可见字符占比 {percent(fp().printableRatio)}，空格占比 {percent(fp().spaceRatio)}
                  。文字像一条密集的“可读字符带”。
                </p>
              </section>
            </Show>

            <Show when={probe() === "rgb"}>
              <section aria-label="RGB 色块视角" class="decoding-probe-view">
                <div class="decoding-microscope__section-title">
                  <strong>RGB 色块视角</strong>
                  <span>每 3 字节一个色块 · 共 {fp().rgbSwatches.length} 个采样</span>
                </div>
                <div class="decoding-rgb-swatches">
                  <For each={fp().rgbSwatches}>
                    {(swatch) => (
                      <span
                        aria-label={`色块 ${swatch.index + 1}，RGB ${swatch.r} ${swatch.g} ${swatch.b}`}
                        style={{ background: `rgb(${swatch.r}, ${swatch.g}, ${swatch.b})` }}
                        title={`#${swatch.index + 1} · R${swatch.r} G${swatch.g} B${swatch.b}`}
                      >
                        <small>{swatch.index + 1}</small>
                      </span>
                    )}
                  </For>
                </div>
                <p class="decoding-microscope__note">
                  相邻色块成片重复，说明字节在反复描绘同一批颜色；这正是像素图常见的指纹。
                </p>
              </section>
            </Show>

            <Show when={probe() === "wave"}>
              <section aria-label="波形采样视角" class="decoding-probe-view">
                <div class="decoding-microscope__section-title">
                  <strong>波形采样视角</strong>
                  <span>中线 128 · 每根柱是一个采样字节</span>
                </div>
                <div aria-label="围绕 128 的字节波形" class="decoding-wave-probe">
                  <span aria-hidden="true" class="decoding-wave-probe__midline" />
                  <For each={fp().wave}>
                    {(value, index) => (
                      <span
                        aria-label={`采样 ${index() + 1}，偏离中线 ${Math.round(value * 128)}`}
                        class="decoding-wave-probe__bar"
                        style={{ height: `${Math.max(4, Math.abs(value) * 46)}px` }}
                        title={`byte ${Math.round(value * 128) + 128}`}
                      />
                    )}
                  </For>
                </div>
                <p class="decoding-microscope__note">
                  数值围绕 128 平滑上下摆动，不像文字也不像成片色块；这正是 8-bit PCM
                  声音采样常见的波形。
                </p>
              </section>
            </Show>
          </>
        )}
      </Show>
    </div>
  );
}

export function PixelLsbMicroscope(
  props: MicroscopeViewProps & {
    payload: { kind: "bmp"; bytes: number[]; width: number; height: number };
  },
) {
  const pixels = createMemo(() => decodeBmp(props.payload.bytes));
  const selectedPixel = () => props.focus?.pixelIndex ?? 0;
  const start = () => Math.floor(selectedPixel() / 8) * 8;
  const groups = createMemo(() => bmpPixelGroups(props.payload.bytes, start(), 8));
  const channel = () => CHANNEL_INDEX[props.controls.channel];
  const storedChannel = () => STORED_CHANNEL_INDEX[props.controls.channel];
  const assembled = createMemo(() => lsbByteForPixels(pixels(), start(), channel()));

  return (
    <div class="decoding-microscope decoding-microscope--lsb">
      <div class="decoding-microscope__summary">
        <span>
          8 个像素 × R/G/B = 24 个字节。只看 {props.controls.channel.toUpperCase()} 通道的{" "}
          <strong>Bit 0</strong>，就能拼回 1 个密文字节。
        </span>
        <button
          class="decoding-lsb-quick"
          onClick={() => props.onFocus?.(pixelFocus(0, "前 8 个像素"))}
          type="button"
        >
          透视前 8 个像素
        </button>
      </div>

      <div class="decoding-lsb-summary">
        <span>
          像素 #{start() + 1}–#{start() + Math.max(1, groups().length)}
        </span>
        <span>{props.controls.channel.toUpperCase()} 通道 · Bit 0 / LSB</span>
        <span class="decoding-lsb-summary__assembled">
          拼出 <code>{assembled().bitString}</code> = <strong>{assembled().value}</strong>{" "}
          <span>
            {start() === 0
              ? "（第 1 个密文字节；通道正确时就是长度）"
              : assembled().printable
                ? `（'${assembled().char}'）`
                : ""}
          </span>
        </span>
      </div>

      <div class="decoding-lsb-grid" role="list" aria-label="8 个像素的 RGB 二进制字节">
        <For each={groups()}>
          {(group) => (
            <article
              aria-label={`像素 ${group.pixelIndex + 1}，x${group.x + 1} y${group.y + 1}`}
              class={props.focus?.pixelIndex === group.pixelIndex ? "is-focus" : ""}
              role="listitem"
            >
              <button
                class="decoding-lsb-grid__pixel"
                onClick={() =>
                  props.onFocus?.(
                    pixelFocus(group.pixelIndex, `像素 ${group.pixelIndex + 1}`, {
                      start: group.offsets[0],
                      end: group.offsets[2] + 1,
                    }),
                  )
                }
                type="button"
              >
                <span aria-hidden="true" style={{ background: `rgb(${group.rgb.join(",")})` }} />
                <strong>#{group.pixelIndex + 1}</strong>
                <small>
                  {group.x + 1},{group.y + 1}
                </small>
              </button>
              <div class="decoding-lsb-grid__bytes">
                <For each={["B", "G", "R"] as const}>
                  {(storedName, storedIndex) => {
                    const value = () => group.stored[storedIndex()];
                    const selected = () => storedIndex() === storedChannel();
                    return (
                      <button
                        aria-label={`像素 ${group.pixelIndex + 1} ${storedName} 字节 ${value()}，二进制 ${binary(
                          value(),
                        )}${selected() ? "，当前通道 LSB" : ""}`}
                        class={selected() ? "is-selected-channel" : ""}
                        onClick={() =>
                          props.onFocus?.(
                            pixelFocus(group.pixelIndex, `像素 ${group.pixelIndex + 1}`, {
                              start: group.offsets[storedIndex()],
                              end: group.offsets[storedIndex()] + 1,
                            }),
                          )
                        }
                        type="button"
                      >
                        <small>
                          {storedName}@{group.offsets[storedIndex()]}
                        </small>
                        <span class="decoding-lsb-bits">
                          <For each={[...binary(value())]}>
                            {(bit, bitIndex) => (
                              <span
                                class={
                                  bitIndex() === 7 && selected()
                                    ? "is-lsb is-one"
                                    : bitIndex() === 7
                                      ? "is-lsb-muted"
                                      : bit === "1"
                                        ? "is-one"
                                        : ""
                                }
                              >
                                {bit}
                              </span>
                            )}
                          </For>
                        </span>
                      </button>
                    );
                  }}
                </For>
              </div>
            </article>
          )}
        </For>
      </div>

      <div aria-label="拼出的隐藏字节" class="decoding-lsb-assembled">
        <For each={assembled().bits}>
          {(bit, index) => (
            <span class={bit === 1 ? "is-one" : ""} title={`像素 ${start() + index() + 1}`}>
              {bit}
            </span>
          )}
        </For>
        <strong>= {assembled().value}</strong>
        <span>{assembled().printable ? `'${assembled().char}'` : "非可见字符"}</span>
      </div>
      <p class="decoding-microscope__note">
        改最低位只会让颜色变动 1/255，肉眼几乎看不出来；但按固定顺序读 8
        个最低位，就得到一个新的字节。
      </p>
    </div>
  );
}

export function RepairHeadersMicroscope(
  props: MicroscopeViewProps & {
    payload: {
      kind: "repair";
      samples: {
        id: RepairSampleId;
        bytes: number[];
        width: number;
        height: number;
        offset: number;
      }[];
    };
  },
) {
  const readouts = createMemo(() =>
    props.payload.samples.map((sample) => ({
      sample,
      offset: readLittleEndian32(sample.bytes, 10),
      width: readLittleEndian32(sample.bytes, 18),
      height: readLittleEndian32(sample.bytes, 22),
    })),
  );
  const activeSample = () => props.focus?.sampleIndex;

  return (
    <div class="decoding-microscope decoding-microscope--repair">
      <div class="decoding-microscope__summary">
        <span>三张病猫的关键文件头字段并排放在一起，差异比像素更早暴露问题</span>
        <span class="decoding-microscope__chip">字节值始终不变 · 只换读法芯片</span>
      </div>
      <div class="decoding-repair-scroll">
        <table aria-label="三张猫图文件头对比" class="decoding-repair-compare">
          <thead>
            <tr>
              <th scope="col">字段</th>
              <For each={readouts()}>
                {(entry, index) => (
                  <th class={activeSample() === index() ? "is-focus" : ""} scope="col">
                    <button
                      onClick={() =>
                        props.onFocus?.(
                          rangeFocus(10, 14, `第 ${index() + 1} 张猫的文件头`, {
                            sampleIndex: index(),
                          }),
                        )
                      }
                      type="button"
                    >
                      <span>0{index() + 1}</span>
                      {REPAIR_NAMES[entry.sample.id]}
                    </button>
                  </th>
                )}
              </For>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">
                像素起点
                <small>bytes[10..13]</small>
              </th>
              <For each={readouts()}>
                {(entry, index) => (
                  <td class={activeSample() === index() ? "is-focus" : ""}>
                    <code class="decoding-repair-compare__raw">{entry.offset.bytes.join(" ")}</code>
                    <span class="decoding-repair-compare__formula">
                      {entry.offset.bytes[0]} + {entry.offset.bytes[1]}×256 +{" "}
                      {entry.offset.bytes[2]}×65536 = <strong>{entry.sample.offset}</strong>
                    </span>
                    <small>
                      {entry.sample.offset === 54
                        ? "标准 54 · 像素紧跟文件头"
                        : `偏移 ${entry.sample.offset} · 中间还有扩展区`}
                    </small>
                  </td>
                )}
              </For>
            </tr>
            <tr>
              <th scope="row">
                有符号高度
                <small>bytes[22..25]</small>
              </th>
              <For each={readouts()}>
                {(entry, index) => (
                  <td class={activeSample() === index() ? "is-focus" : ""}>
                    <code class="decoding-repair-compare__raw">{entry.height.bytes.join(" ")}</code>
                    <span class="decoding-repair-compare__formula">
                      {entry.height.negative ? "补码 → " : "正数 → "}
                      <strong>{entry.height.signed}</strong>
                    </span>
                    <small>
                      {entry.height.negative
                        ? "负高度：文件从上往下存行"
                        : "正高度：文件从下往上存行，需翻转"}
                    </small>
                  </td>
                )}
              </For>
            </tr>
            <tr>
              <th scope="row">
                宽度
                <small>bytes[18..21]</small>
              </th>
              <For each={readouts()}>
                {(entry, index) => (
                  <td class={activeSample() === index() ? "is-focus" : ""}>
                    <code class="decoding-repair-compare__raw">{entry.width.bytes.join(" ")}</code>
                    <span class="decoding-repair-compare__formula">
                      <strong>{entry.width.unsigned}</strong> 像素 / 行
                    </span>
                  </td>
                )}
              </For>
            </tr>
            <tr>
              <th scope="row">
                开头 32 字节
                <small>只读切片</small>
              </th>
              <For each={readouts()}>
                {(entry, index) => (
                  <td class={activeSample() === index() ? "is-focus" : ""}>
                    <div class="decoding-repair-slice">
                      <For each={entry.sample.bytes.slice(0, 32)}>
                        {(byte, byteIndex) => (
                          <span
                            class={
                              byteIndex() >= 10 && byteIndex() < 14
                                ? "is-offset"
                                : byteIndex() >= 22 && byteIndex() < 26
                                  ? "is-height"
                                  : byteIndex() >= 18 && byteIndex() < 22
                                    ? "is-width"
                                    : ""
                            }
                            title={`data[${byteIndex()}] = ${byte}`}
                          >
                            {byte}
                          </span>
                        )}
                      </For>
                    </div>
                    <small>蓝=宽度 · 黄=起点 · 红=高度</small>
                  </td>
                )}
              </For>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="decoding-microscope__note">
        第一列看像素起点（54 还是扩展偏移），第三列看高度是否变成负数；颜色不对时，
        文件头通常一样，问题在右侧的通道芯片。
      </p>
    </div>
  );
}
