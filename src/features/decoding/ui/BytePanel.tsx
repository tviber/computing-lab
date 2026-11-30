import { createMemo, Match, Switch } from "solid-js";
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
import type { DecodingFocus } from "./decodingFocus.ts";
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
  if (stageIndex === 3) return "BMP 文件头字段可点开 · 像素色标可联动";
  if (stageIndex === 4) return "元信息 + 前 128 字节 + 三种指纹探针";
  if (stageIndex === 5) return "8 个像素 × RGB = 24 个字节 · 只读 LSB";
  return "三张病猫的文件头并排对比";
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

  return (
    <section aria-label="原始字节流" class="decoding-byte-panel decoding-byte-microscope">
      <header>
        <h3>原始字节流 · 字节流显微镜</h3>
        <div class="decoding-byte-panel__notes">
          <span class="decoding-byte-panel__field-label">{stageNotes(stageIndex())}</span>
          <span>只读 / 数据始终不变</span>
        </div>
      </header>
      <div class="decoding-byte-scroll" tabindex={0}>
        <Switch>
          <Match when={props.payload.kind === "codes"}>
            <CodesMicroscope
              controls={controls()}
              focus={props.focus}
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
              onFillControl={props.onFillControl}
              onFocus={props.onFocus}
              payload={props.payload as RepairPayload}
              stageIndex={stageIndex()}
            />
          </Match>
        </Switch>
      </div>
    </section>
  );
}
