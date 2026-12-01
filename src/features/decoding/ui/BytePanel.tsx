import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  Match,
  Show,
  Switch,
} from "solid-js";
import { DisclosureChevron } from "../../../shared/ui/DisclosureChevron";
import { defaultControls } from "../domain/forensics.ts";
import type { DecodingControls, LabPayload } from "../domain/protocol.ts";
import {
  BitsMicroscope,
  BmpMicroscope,
  CodesMicroscope,
  FilesMicroscope,
  PixelLsbMicroscope,
  RepairHeadersMicroscope,
} from "./ByteMicroscopeViews.tsx";
import { ByteInspector } from "./ByteInspector.tsx";
import type { DecodingFocus } from "./decodingFocus.ts";
import type { ByteDetail } from "./byteDetail.ts";
import "./decoding-microscope.css";

type CodesPayload = Extract<LabPayload, { kind: "codes" }>;
type BitsPayload = Extract<LabPayload, { kind: "bits" }>;
type BmpPayload = Extract<LabPayload, { kind: "bmp" }>;
type FilesPayload = Extract<LabPayload, { kind: "files" }>;
type RepairPayload = Extract<LabPayload, { kind: "repair" }>;

function inferredStage(payload: LabPayload): number {
  if (payload.kind === "codes") return 1;
  if (payload.kind === "bits") return 2;
  if (payload.kind === "files") return 4;
  if (payload.kind === "repair") return 6;
  return 3;
}

function stageNotes(stageIndex: number): string {
  if (stageIndex === 1) return "原始字节 × 字符表 · 前 3 字节高亮";
  if (stageIndex === 2) return "随偏移 / 位宽 / 位序实时切块";
  if (stageIndex === 3) return "点文件头字段，或点按字节查看十六进制";
  if (stageIndex === 4) return "元信息 + 短切片 + 三种指纹探针";
  if (stageIndex === 5) return "8 个像素 × RGB · 只读最低位";
  return "三张损坏猫图的文件头并排对比";
}

export function BytePanel(props: {
  payload: LabPayload;
  stageIndex?: number;
  controls?: DecodingControls;
  focus?: DecodingFocus;
  onFocus?: (focus: DecodingFocus) => void;
  onFillControl?: (patch: Partial<DecodingControls>) => void;
}) {
  const stageIndex = createMemo(() => props.stageIndex ?? inferredStage(props.payload));
  const controls = createMemo(() => props.controls ?? defaultControls(stageIndex()));
  const [inspect, setInspect] = createSignal<ByteDetail | null>(null);
  const [expanded, setExpanded] = createSignal(true);
  const panelId = createUniqueId();

  createEffect(stageIndex, () => {
    setExpanded(true);
  });

  return (
    <section
      aria-label="原始字节流"
      class={`decoding-byte-panel decoding-byte-microscope is-stage-${stageIndex()}${
        expanded() ? "" : " is-collapsed"
      }`}
    >
      <header>
        <button
          aria-controls={panelId}
          aria-expanded={expanded() ? "true" : "false"}
          class="decoding-byte-panel__toggle"
          onClick={() => setExpanded((open) => !open)}
          type="button"
        >
          <DisclosureChevron expandDirection="down" open={expanded()} size={13} />
          <h3>字节流显微镜</h3>
        </button>
        <Show
          fallback={
            <div class="decoding-byte-panel__notes">
              <span class="decoding-byte-panel__field-label">{stageNotes(stageIndex())}</span>
              <span>点按字节看详情</span>
            </div>
          }
          when={inspect()}
        >
          {(detail) => <ByteInspector detail={detail()} />}
        </Show>
      </header>
      <Show when={expanded()}>
        <div class="decoding-byte-scroll" id={panelId}>
          <Switch>
            <Match when={props.payload.kind === "codes"}>
              <CodesMicroscope
                controls={controls()}
                focus={props.focus}
                onInspect={setInspect}
                onFillControl={props.onFillControl}
                onFocus={props.onFocus}
                payload={props.payload as CodesPayload}
                stageIndex={stageIndex()}
              />
            </Match>
            <Match when={props.payload.kind === "bits"}>
              <BitsMicroscope
                controls={controls()}
                focus={props.focus}
                onInspect={setInspect}
                onFillControl={props.onFillControl}
                onFocus={props.onFocus}
                payload={props.payload as BitsPayload}
                stageIndex={stageIndex()}
              />
            </Match>
            <Match when={props.payload.kind === "bmp" && stageIndex() === 5}>
              <PixelLsbMicroscope
                controls={controls()}
                focus={props.focus}
                onInspect={setInspect}
                onFillControl={props.onFillControl}
                onFocus={props.onFocus}
                payload={props.payload as BmpPayload}
                stageIndex={stageIndex()}
              />
            </Match>
            <Match when={props.payload.kind === "bmp"}>
              <BmpMicroscope
                controls={controls()}
                focus={props.focus}
                onInspect={setInspect}
                onFillControl={props.onFillControl}
                onFocus={props.onFocus}
                payload={props.payload as BmpPayload}
                stageIndex={stageIndex()}
              />
            </Match>
            <Match when={props.payload.kind === "files"}>
              <FilesMicroscope
                controls={controls()}
                focus={props.focus}
                onInspect={setInspect}
                onFillControl={props.onFillControl}
                onFocus={props.onFocus}
                payload={props.payload as FilesPayload}
                stageIndex={stageIndex()}
              />
            </Match>
            <Match when={props.payload.kind === "repair"}>
              <RepairHeadersMicroscope
                controls={controls()}
                focus={props.focus}
                onInspect={setInspect}
                onFillControl={props.onFillControl}
                onFocus={props.onFocus}
                payload={props.payload as RepairPayload}
                stageIndex={stageIndex()}
              />
            </Match>
          </Switch>
        </div>
      </Show>
    </section>
  );
}
