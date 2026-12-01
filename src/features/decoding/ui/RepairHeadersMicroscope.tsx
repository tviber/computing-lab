import { createMemo, For } from "solid-js";
import { readLittleEndian32 } from "../domain/byteMicroscope.ts";
import type { RepairSampleId } from "../domain/protocol.ts";
import { rangeFocus } from "./decodingFocus.ts";
import type { MicroscopeViewProps } from "./microscopeView.ts";

const REPAIR_NAMES: Record<RepairSampleId, string> = {
  offset: "起点猫",
  channels: "通道猫",
  height: "行序猫",
};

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
        <span>同一组字段并排看差异，再换右侧读法。</span>
        <span class="decoding-microscope__chip">字节值不变</span>
      </div>
      <div class="decoding-repair-scroll">
        <table aria-label="三张猫图文件头对比" class="decoding-repair-table">
          <thead>
            <tr>
              <th scope="col">字段</th>
              <For each={readouts()}>
                {(entry, index) => (
                  <th
                    class={activeSample() === index() ? "is-focus" : ""}
                    onMouseEnter={() =>
                      props.onInspect?.({
                        value: entry.offset.bytes[0],
                        offset: 10,
                        label: REPAIR_NAMES[entry.sample.id],
                        context: "像素起点首字节",
                      })
                    }
                    scope="col"
                  >
                    <button
                      aria-label={`${String(index() + 1).padStart(2, "0")} · ${
                        REPAIR_NAMES[entry.sample.id]
                      }`}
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
                      <strong>{REPAIR_NAMES[entry.sample.id]}</strong>
                    </button>
                  </th>
                )}
              </For>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">
                起点 <small>bytes[10..13]</small>
              </th>
              <For each={readouts()}>
                {(entry) => (
                  <td>
                    <strong>{entry.sample.offset}</strong>
                    <code>{entry.offset.bytes.join(" ")}</code>
                    <span>
                      {entry.offset.bytes[0]} + {entry.offset.bytes[1]}×256 ={" "}
                      {entry.offset.bytes[0] + entry.offset.bytes[1] * 256}
                    </span>
                    <small>
                      {entry.sample.offset === 54
                        ? "标准 54 · 紧跟文件头"
                        : `偏移 ${entry.sample.offset} · 有扩展区`}
                    </small>
                  </td>
                )}
              </For>
            </tr>
            <tr>
              <th scope="row">
                高度 <small>bytes[22..25]</small>
              </th>
              <For each={readouts()}>
                {(entry) => (
                  <td>
                    <strong>
                      {entry.height.negative ? "补码 → " : "正数 → "}
                      {entry.height.signed}
                    </strong>
                    <code>{entry.height.bytes.join(" ")}</code>
                    <small>
                      {entry.height.negative
                        ? "负高度：从上往下存行"
                        : "正高度：从下往上存行，需翻转"}
                    </small>
                  </td>
                )}
              </For>
            </tr>
            <tr>
              <th scope="row">
                宽度 <small>bytes[18..21]</small>
              </th>
              <For each={readouts()}>
                {(entry) => (
                  <td>
                    <strong>{entry.width.unsigned}</strong>
                    <code>{entry.width.bytes.join(" ")}</code>
                    <small>像素 / 行</small>
                  </td>
                )}
              </For>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="decoding-microscope__note">
        起点、高度、宽度是同一组字节的不同读法。颜色不对时，问题通常在右侧通道设置。
      </p>
    </div>
  );
}
