import { createMemo, For, Show } from "solid-js";
import { createTooltipController } from "@ui-sdk/solid/tooltip";
import { HintLayer, HintTrigger, type HintPayload } from "../../../shared/ui/Hint";
import { decodeBmp } from "../domain/bmp.ts";
import { bmpPixelGroups, lsbByteForPixels } from "../domain/byteMicroscope.ts";
import { pixelFocus } from "./decodingFocus.ts";
import type { MicroscopeViewProps } from "./microscopeView.ts";
import { CHANNEL_INDEX, STORED_CHANNEL_INDEX } from "./microscopeView.ts";

export function PixelLsbMicroscope(
  props: MicroscopeViewProps & {
    payload: { kind: "bmp"; bytes: number[]; width: number; height: number };
  },
) {
  const hints = createTooltipController<HintPayload>();
  const pixels = createMemo(() => decodeBmp(props.payload.bytes));
  const selectedPixel = () => props.focus?.pixelIndex ?? 0;
  const start = () => Math.floor(selectedPixel() / 8) * 8;
  const groups = createMemo(() => bmpPixelGroups(props.payload.bytes, start(), 8));
  const channel = () => CHANNEL_INDEX[props.controls.channel];
  const channelName = () => props.controls.channel.toUpperCase();
  const assembled = createMemo(() => lsbByteForPixels(pixels(), start(), channel()));

  return (
    <div class="decoding-microscope decoding-microscope--lsb">
      <div class="decoding-microscope__summary">
        <span>只看当前通道的 Bit 0，8 个像素拼回 1 个密文字节。</span>
        <div class="decoding-microscope__actions">
          <button
            class="decoding-lsb-quick"
            onClick={() => props.onFocus?.(pixelFocus(0, "前 8 个像素"))}
            type="button"
          >
            透视前 8 个像素
          </button>
        </div>
      </div>

      <div class="decoding-lsb-summary">
        <span class="decoding-lsb-summary__range">
          像素 #{start() + 1}–#{start() + Math.max(1, groups().length)}
        </span>
        <span>{channelName()} 通道 · Bit 0</span>
        <span class="decoding-lsb-summary__assembled">
          → <strong>{assembled().value}</strong>
          <Show when={start() === 0}> · 长度字节</Show>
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
              <HintTrigger
                class="decoding-lsb-grid__pixel"
                onClick={() =>
                  props.onFocus?.(
                    pixelFocus(group.pixelIndex, `像素 ${group.pixelIndex + 1}`, {
                      start: group.offsets[0],
                      end: group.offsets[2] + 1,
                    }),
                  )
                }
                controller={hints}
                payload={{
                  title: `像素 #${group.pixelIndex + 1}`,
                  body: `坐标 (${group.x + 1}, ${group.y + 1})`,
                  meta: `RGB(${group.rgb.join(", ")})`,
                }}
                type="button"
              >
                <span aria-hidden="true" style={{ background: `rgb(${group.rgb.join(",")})` }} />
                <strong>#{group.pixelIndex + 1}</strong>
              </HintTrigger>
              <div class="decoding-lsb-channels">
                <For each={["R", "G", "B"] as const}>
                  {(name, index) => {
                    const value = () => group.rgb[index()];
                    const storedIndex = () =>
                      STORED_CHANNEL_INDEX[name.toLowerCase() as "r" | "g" | "b"];
                    const selected = () => name.toLowerCase() === props.controls.channel;
                    const inspect = () =>
                      props.onInspect?.({
                        value: value(),
                        offset: group.offsets[storedIndex()],
                        label: `${name} 通道`,
                        context: `像素 #${group.pixelIndex + 1} · (${group.x + 1}, ${group.y + 1})`,
                      });
                    return (
                      <button
                        aria-label={`像素 ${group.pixelIndex + 1} ${name} 通道 ${value()}，最低位 ${
                          value() & 1
                        }${selected() ? "，当前通道" : ""}`}
                        aria-pressed={selected() ? "true" : "false"}
                        class={
                          selected()
                            ? "decoding-lsb-channel is-selected-channel"
                            : "decoding-lsb-channel"
                        }
                        onClick={() => {
                          inspect();
                          props.onFillControl?.({ channel: name.toLowerCase() as "r" | "g" | "b" });
                          props.onFocus?.(
                            pixelFocus(group.pixelIndex, `像素 ${group.pixelIndex + 1}`, {
                              start: group.offsets[storedIndex()],
                              end: group.offsets[storedIndex()] + 1,
                            }),
                          );
                        }}
                        onFocus={inspect}
                        onMouseEnter={inspect}
                        type="button"
                      >
                        <span>{name}</span>
                        <Show when={selected()}>
                          <strong>{value()}</strong>
                          <em class={value() & 1 ? "is-one" : ""}>{value() & 1}</em>
                        </Show>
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
        <div class="decoding-lsb-assembled__bits decoding-lsb-bits">
          <For each={assembled().bits}>
            {(bit, index) => (
              <HintTrigger
                as="span"
                class={bit === 1 ? "is-one is-lsb" : "is-lsb"}
                controller={hints}
                payload={{
                  title: `像素 ${start() + index() + 1}`,
                  body: `${channelName()} 通道 Bit 0 = ${bit}`,
                }}
                tabindex={-1}
              >
                {bit}
              </HintTrigger>
            )}
          </For>
        </div>
        <div class="decoding-lsb-assembled__readout">
          <strong>{assembled().value}</strong>
          <span>DEC</span>
          <code>0b{assembled().bitString}</code>
          <span class="decoding-lsb-assembled__char">
            {assembled().printable ? `'${assembled().char}' ASCII` : "不可打印"}
          </span>
          <Show when={start() === 0}>
            <span class="decoding-lsb-assembled__tag">长度字节</span>
          </Show>
        </div>
      </div>
      <p class="decoding-microscope__note">
        改最低位只会让颜色变动 1/255，肉眼几乎看不出来；但按固定顺序读 8
        个最低位，就得到一个新的字节。
      </p>
      <HintLayer controller={hints} />
    </div>
  );
}
