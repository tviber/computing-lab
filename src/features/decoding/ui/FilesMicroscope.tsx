import { createMemo, createSignal, For, Show } from "solid-js";
import { createTooltipController } from "@ui-sdk/solid/tooltip";
import { HintLayer, HintTrigger, type HintPayload } from "../../../shared/ui/Hint";
import { isPrintableAscii } from "../domain/byteMicroscope.ts";
import { fileFingerprint, type FingerprintProbe } from "../domain/fileFingerprint.ts";
import type { LabFile } from "../domain/protocol.ts";
import { byteText } from "./byteDetail.ts";
import type { MicroscopeViewProps } from "./microscopeView.ts";
import { percent } from "./microscopeView.ts";
import { rangeFocus } from "./decodingFocus.ts";

const PROBES: { id: FingerprintProbe; label: string; note: string }[] = [
  { id: "ascii", label: "ASCII 区间", note: "字符 / 空格密度" },
  { id: "rgb", label: "RGB 色块", note: "三字节成一块" },
  { id: "wave", label: "波形采样", note: "围绕 128 摆动" },
];

const FILE_SLICE_SIZE = 64;

function fileMeta(file: LabFile): string {
  return `${file.bytes.length.toLocaleString("en-US")} B`;
}

export function FilesMicroscope(
  props: MicroscopeViewProps & { payload: { kind: "files"; files: LabFile[] } },
) {
  const hints = createTooltipController<HintPayload>();
  const [localSelected, setLocalSelected] = createSignal(0);
  const [probe, setProbe] = createSignal<FingerprintProbe>("ascii");
  const selected = () => props.focus?.sampleIndex ?? localSelected();
  const file = createMemo(() => props.payload.files[selected()] ?? props.payload.files[0]);
  const fingerprint = createMemo(() => (file() ? fileFingerprint(file().bytes) : null));
  const slice = createMemo(() => file()?.bytes.slice(0, FILE_SLICE_SIZE) ?? []);
  const spaces = createMemo(() => slice().filter((byte) => byte === 32).length);

  return (
    <div class="decoding-microscope decoding-microscope--files">
      <div class="decoding-microscope__summary">
        <span>先看字节指纹，再验证读取。</span>
        <span class="decoding-microscope__chip">前 {FILE_SLICE_SIZE} 字节</span>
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
            </button>
          )}
        </For>
      </div>

      <Show when={fingerprint()}>
        {(fp) => (
          <>
            <div class="decoding-fingerprint-meta">
              <span>
                <small>长度</small>
                <strong>{fp().length.toLocaleString("en-US")}</strong>
              </span>
              <span>
                <small>不同值</small>
                <strong>{fp().uniqueBytes}</strong>
              </span>
              <span>
                <small>空格</small>
                <strong>{spaces()}</strong>
              </span>
              <span>
                <small>128 平滑度</small>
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
                  <span>前 {FILE_SLICE_SIZE} 字节 · 悬停看字符</span>
                </div>
                <div class="decoding-ascii-slice">
                  <For each={slice()}>
                    {(byte, index) => (
                      <HintTrigger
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
                        onMouseEnter={() =>
                          props.onInspect?.({
                            value: byte,
                            offset: index(),
                            label: "ASCII 字节",
                            context: `${file()?.id ?? "文件"} · 第 ${index() + 1} 个`,
                          })
                        }
                        controller={hints}
                        payload={{
                          title: `第 ${index() + 1} 个字节`,
                          body: `${byte} · 0x${byte.toString(16).toUpperCase().padStart(2, "0")} · ${byteText(byte)}`,
                          meta: isPrintableAscii(byte) ? "可打印 ASCII" : "二进制字节",
                        }}
                        onClick={() =>
                          props.onInspect?.({
                            value: byte,
                            offset: index(),
                            label: "ASCII 字节",
                            context: `${file()?.id ?? "文件"} · 第 ${index() + 1} 个`,
                          })
                        }
                        type="button"
                      >
                        <code>{byte}</code>
                      </HintTrigger>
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
                      <HintTrigger
                        as="span"
                        aria-label={`色块 ${swatch.index + 1}，RGB ${swatch.r} ${swatch.g} ${swatch.b}`}
                        controller={hints}
                        payload={{
                          title: `色块 #${swatch.index + 1}`,
                          body: `RGB(${swatch.r}, ${swatch.g}, ${swatch.b})`,
                        }}
                        style={{ background: `rgb(${swatch.r}, ${swatch.g}, ${swatch.b})` }}
                        tabindex={-1}
                      >
                        <small>{swatch.index + 1}</small>
                      </HintTrigger>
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
                      <HintTrigger
                        as="span"
                        aria-label={`采样 ${index() + 1}，偏离中线 ${Math.round(value * 128)}`}
                        class="decoding-wave-probe__bar"
                        controller={hints}
                        payload={{
                          title: `采样 ${index() + 1}`,
                          body: `字节 ${Math.round(value * 128) + 128}`,
                          meta: `偏离中线 ${Math.round(value * 128)}`,
                        }}
                        style={{ height: `${Math.max(4, Math.abs(value) * 46)}px` }}
                        tabindex={-1}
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
      <HintLayer controller={hints} />
    </div>
  );
}
