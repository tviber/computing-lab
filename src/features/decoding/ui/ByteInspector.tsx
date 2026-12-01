import { Show } from "solid-js";
import { byteBinary, byteHex, byteText, isBytePrintable, type ByteDetail } from "./byteDetail.ts";

export function ByteInspector(props: { detail: ByteDetail | null }) {
  return (
    <aside aria-label="字节详情" aria-live="polite" class="decoding-byte-inspector is-inline">
      <Show
        fallback={<span class="decoding-byte-inspector__empty">点按或悬停任意字节查看详情</span>}
        when={props.detail}
      >
        {(detail) => (
          <>
            <div class="decoding-byte-inspector__identity">
              <strong>{detail().label ?? "字节"}</strong>
              <Show when={detail().offset !== undefined}>
                <code>data[{detail().offset}]</code>
              </Show>
              <Show when={detail().context}>
                <small>{detail().context}</small>
              </Show>
            </div>
            <div class="decoding-byte-inspector__metric">
              <strong>{detail().value}</strong>
              <small>DEC</small>
            </div>
            <div class="decoding-byte-inspector__metric">
              <code>0x{byteHex(detail().value)}</code>
              <small>HEX</small>
            </div>
            <div
              aria-label={`二进制 ${byteBinary(detail().value)}`}
              class="decoding-byte-inspector__binary"
            >
              <code>{byteBinary(detail().value)}</code>
              <small>BIN</small>
            </div>
            <div class="decoding-byte-inspector__char">
              <Show
                fallback={<span class="is-unprintable">不可打印</span>}
                when={isBytePrintable(detail().value)}
              >
                <code>{byteText(detail().value)}</code>
                <small>CHAR</small>
              </Show>
            </div>
          </>
        )}
      </Show>
    </aside>
  );
}
