import { createMemo, For, Show } from "solid-js";
import type { LabPayload } from "../domain/protocol.ts";
import { ByteTable } from "./ByteTable.tsx";

export function BytePanel(props: { payload: LabPayload }) {
  const sources = createMemo(() => {
    const payload = props.payload;
    if (payload.kind === "codes") return [{ label: "密码纸原始数值", bytes: payload.codes }];
    if (payload.kind === "bits") return [];
    if (payload.kind === "bmp") return [{ label: "BMP 字节", bytes: payload.bytes }];
    if (payload.kind === "files")
      return payload.files.map((file, index) => ({
        label: `文件 ${index + 1} 字节`,
        bytes: file.bytes,
      }));
    return payload.samples.map((sample, index) => ({
      label: `影像 ${index + 1} BMP 字节`,
      bytes: sample.bytes,
    }));
  });
  return (
    <section aria-label="原始字节流" class="decoding-byte-panel">
      <header>
        <h3>原始字节流</h3>
        <span>只读 / 数据始终不变</span>
      </header>
      <div class="decoding-byte-scroll" tabindex={0}>
        <Show when={props.payload.kind === "bits" ? props.payload : null}>
          {(payload) => (
            <pre aria-label="连续二进制流" class="decoding-bit-stream">
              {payload().groups.join("")}
            </pre>
          )}
        </Show>
        <For each={sources()}>
          {(source) => (
            <ByteTable
              bytes={source.bytes}
              label={source.label}
              headerLength={source.bytes[0] === 66 && source.bytes[1] === 77 ? 54 : 0}
            />
          )}
        </For>
      </div>
    </section>
  );
}
