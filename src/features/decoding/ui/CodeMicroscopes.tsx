import { createMemo, For, Show } from "solid-js";
import { createTooltipController } from "@ui-sdk/solid/tooltip";
import { HintLayer, HintTrigger, type HintPayload } from "../../../shared/ui/Hint";
import { bitStreamView, codeByteRows, cribRows } from "../domain/byteMicroscope.ts";
import type { MicroscopeViewProps } from "./microscopeView.ts";
import { focusContainsByte, rangeFocus } from "./decodingFocus.ts";

export function CodesMicroscope(
  props: MicroscopeViewProps & { payload: { kind: "codes"; codes: number[] } },
) {
  const hints = createTooltipController<HintPayload>();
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
      </div>

      <section aria-label="字符编码字节切片" class="decoding-code-strip">
        <div class="decoding-microscope__section-title">
          <strong>整串字节</strong>
          <span>
            {rows().length < props.payload.codes.length
              ? `前 ${rows().length} / ${props.payload.codes.length} 个`
              : `${rows().length} 个字节`}
          </span>
        </div>
        <div class="decoding-code-strip__cells">
          <For each={rows()}>
            {(row) => (
              <HintTrigger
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
                controller={hints}
                payload={{
                  title: `第 ${row.index + 1} 个字节`,
                  body: `${row.raw} ${effectiveShift() >= 0 ? "+" : ""}${effectiveShift()} → ${row.char}`,
                  meta: row.printable ? (row.space ? "空格" : "ASCII") : "不可读",
                }}
                type="button"
              >
                <span>{row.raw}</span>
                <strong>{row.char}</strong>
              </HintTrigger>
            )}
          </For>
        </div>
      </section>
      <HintLayer controller={hints} />
    </div>
  );
}

export function BitsMicroscope(
  props: MicroscopeViewProps & { payload: { kind: "bits"; groups: string[] } },
) {
  const hints = createTooltipController<HintPayload>();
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
                {(bit, index) => (
                  <HintTrigger
                    as="span"
                    controller={hints}
                    payload={{ title: `位 ${index()}`, body: `值 ${bit}` }}
                    tabindex={-1}
                  >
                    {bit}
                  </HintTrigger>
                )}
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
            <HintTrigger
              as="li"
              aria-label={`第 ${group.index + 1} 组，二进制 ${group.orderedBits}，十进制 ${group.value}，字符 ${group.char}`}
              class={group.space ? "is-space" : group.printable ? "is-printable" : "is-noise"}
              controller={hints}
              payload={{
                title: `第 ${group.index + 1} 组 · 位 ${group.startBit}–${group.endBit - 1}`,
                body: `二进制 ${group.orderedBits}`,
                meta: `十进制 ${group.value} · ${group.printable ? `字符 ${group.char}` : "非可见字符"}`,
              }}
              tabindex={-1}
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
            </HintTrigger>
          )}
        </For>
      </ol>
      <p class="decoding-microscope__note">
        当分组刚好落在 32（空格）时，整句话就会“突然读得通”。先调起始位，再试 5/6/7/8 位宽。
      </p>
      <HintLayer controller={hints} />
    </div>
  );
}
