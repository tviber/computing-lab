import { createMemo, For, Show } from "solid-js";
import type { LabPayload } from "../domain/protocol.ts";
import { ByteTable } from "./ByteTable.tsx";

function isBmp(bytes: readonly number[]): boolean {
  return bytes[0] === 66 && bytes[1] === 77;
}

function bmpPixelOffset(bytes: readonly number[]): number | null {
  if (!isBmp(bytes) || bytes.length < 14) return null;
  const offset =
    (bytes[10] ?? 0) +
    ((bytes[11] ?? 0) << 8) +
    ((bytes[12] ?? 0) << 16) +
    ((bytes[13] ?? 0) << 24);
  return offset >= 54 && offset <= bytes.length ? offset : null;
}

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
  const hasBmpField = createMemo(() => sources().some((source) => isBmp(source.bytes)));
  return (
    <section aria-label="原始字节流" class="decoding-byte-panel">
      <header>
        <h3>原始字节流</h3>
        <div class="decoding-byte-panel__notes">
          <Show when={hasBmpField()}>
            <span class="decoding-byte-panel__field-label">bytes[10..13] · 像素起点字段</span>
          </Show>
          <span>只读 / 数据始终不变</span>
        </div>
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
              fieldLabel={isBmp(source.bytes) ? "像素起点字段" : undefined}
              fieldStart={isBmp(source.bytes) ? 10 : undefined}
              label={source.label}
              headerLength={bmpPixelOffset(source.bytes) ?? 0}
            />
          )}
        </For>
      </div>
    </section>
  );
}
