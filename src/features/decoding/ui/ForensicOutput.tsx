import type { JSX } from "@solidjs/web";
import { createEffect, For, Show } from "solid-js";
import { MobileStickyPreview } from "../../../shared/ui/MobileStickyPreview";
import type { DecodingLabViewModel } from "../controller/viewModel.ts";
import { decodeBmp, pixelDiffCount, readBmpPixelOffset, type PixelMatrix } from "../domain/bmp.ts";
import { labelOf, wrongDecoderHint } from "../domain/fileFingerprint.ts";
import type {
  DecoderChoice,
  DecodingControls,
  FileVerdict,
  LabFile,
  LabPayload,
} from "../domain/protocol.ts";
import type { DecodingStageDef } from "../domain/stages.ts";
import { AudioScope } from "./ForensicAudio.tsx";
import { PixelCanvas } from "./PixelCanvas.tsx";
import { pixelFocus, type DecodingFocus } from "./decodingFocus.ts";

const faultCopy: Record<string, string> = {
  offset: "像素起点读错 · 噪点猫",
  channels: "颜色通道读反 · 蓝精灵猫",
  height: "行序读反 · 倒挂猫",
};

type SelectedPixelReadout = {
  index: number;
  x: number;
  y: number;
  rgb: readonly number[];
};

type Props = {
  stage: DecodingStageDef | null;
  payload: LabPayload | null;
  controls: DecodingControls;
  output: DecodingLabViewModel["output"];
  focus?: DecodingFocus;
  manualPixels: PixelMatrix | null;
  targetDiff: number | null;
  selectedPixelIndex: number | null;
  selectedPixelReadout: SelectedPixelReadout | null;
  bmpFeedback: string;
  xrayFeedback: string;
  currentFile: LabFile | undefined;
  currentPrediction: DecoderChoice | null;
  currentVerified: DecoderChoice | null;
  currentVerifiedCorrect: boolean;
  decodedProduct: FileVerdict | null;
  fileAdopted: boolean;
  repairFrames: PixelMatrix[];
  isPlaying: boolean;
  muted: boolean;
  audioError: string | null;
  outputSummary: JSX.Element;
  onFocus?: (focus: DecodingFocus) => void;
  onPlay: () => void;
  onStop: () => void;
  onToggleMute: () => void;
  onAdopt: (decoder: DecoderChoice) => void;
};

export function ForensicOutput(props: Props) {
  const adopt = (decoder: DecoderChoice) => {
    if (props.currentFile) props.onAdopt(decoder);
  };

  return (
    <MobileStickyPreview
      class="decoding-mobile-output"
      defaultExpanded={props.manualPixels !== null}
      label="OUTPUT / E-01"
      summary={props.outputSummary}
    >
      <section aria-label="实时解码输出" class="decoding-instrument__screen">
        <div class="decoding-instrument__screen-top">
          <span>OUTPUT / E-01</span>
          <Show when={props.stage?.index === 3 && props.targetDiff !== null}>
            <span class={props.targetDiff === 0 ? "is-aligned" : ""}>
              {props.targetDiff === 0 ? "SIGNAL LOCKED" : `${props.targetDiff} px misaligned`}
            </span>
          </Show>
          <Show when={props.stage?.index === 5}>
            <span>
              {props.controls.channel.toUpperCase()} · BIT {props.controls.bitPlane}
            </span>
          </Show>
        </div>

        <Show when={props.stage?.index === 1 || props.stage?.index === 2}>
          <div class="decoding-instrument__text-result" aria-live="polite">
            <code>
              {props.output?.lastRun && "text" in props.output.lastRun
                ? props.output.lastRun.text
                : "等待读取…"}
            </code>
          </div>
          <div class="decoding-instrument__screen-foot">
            <span>ASCII</span>
            <span>
              {props.stage?.index === 2
                ? `${props.controls.groupSize}-BIT · ${props.controls.bitOrder.toUpperCase()}`
                : `SHIFT ${props.controls.shift}`}
            </span>
          </div>
        </Show>

        <Show when={props.stage?.index === 3 && props.manualPixels}>
          {(pixels) => (
            <div class="decoding-instrument__pixel-output">
              <PixelCanvas
                ariaLabel="BMP 实时解码图像（点击像素联动字节）"
                diffAgainst={props.output?.targetPixels ?? undefined}
                grid={false}
                onPixelClick={(index) => props.onFocus?.(pixelFocus(index, "BMP 像素"))}
                pixelSize={Math.max(
                  3,
                  Math.floor(256 / Math.max(pixels().length, pixels()[0]?.length ?? 1)),
                )}
                pixels={pixels()}
                selectedPixel={props.selectedPixelIndex}
              />
              <p>{props.bmpFeedback}</p>
              <Show when={props.selectedPixelReadout}>
                {(pixel) => (
                  <p class="decoding-instrument__pixel-readout" aria-live="polite">
                    PIXEL #{pixel().index} · ({pixel().x}, {pixel().y}) · RGB{" "}
                    {pixel().rgb.join(" / ")}
                  </p>
                )}
              </Show>
            </div>
          )}
        </Show>

        <Show when={props.stage?.index === 4 && props.currentFile}>
          <div class="decoding-instrument__file-output">
            <p class="decoding-instrument__file-label">
              {props.currentFile?.id}{" "}
              <span>
                ·{" "}
                {props.currentVerified
                  ? `${labelOf(props.currentVerified)} 槽`
                  : props.currentPrediction
                    ? `${labelOf(props.currentPrediction)} · 待验证`
                    : "尚未贴标签"}
              </span>
            </p>
            <Show
              when={props.decodedProduct}
              fallback={
                <div class="decoding-instrument__file-empty">
                  <strong>阶段一：先凭字节指纹判断</strong>
                  <p>
                    上方字节流只展示元信息、前 64
                    字节和三种探针。贴好标签后按「验证读取」，才会接上解码器。
                  </p>
                </div>
              }
            >
              {(readout) => (
                <>
                  <p
                    class={`decoding-instrument__verdict ${
                      props.currentVerifiedCorrect ? "is-correct" : "is-wrong"
                    }`}
                    role="status"
                  >
                    <strong>{props.currentVerifiedCorrect ? "判断正确" : "判断错误"}</strong>
                    <span>
                      {props.currentVerifiedCorrect
                        ? `这就是 ${labelOf(readout().decoder)} 读出来的产物。`
                        : `下面显示的是 ${labelOf(readout().decoder)} 解码器的实际输出，不是错误提示。`}
                    </span>
                  </p>
                  <Show when={readout().decoder === "text"}>
                    <pre class="decoding-instrument__decoded-text">{readout().text}</pre>
                  </Show>
                  <Show when={readout().decoder === "image" && readout().pixels}>
                    <PixelCanvas
                      ariaLabel="图像槽解码结果"
                      grid={false}
                      pixelSize={16}
                      pixels={readout().pixels!}
                    />
                  </Show>
                  <Show when={readout().decoder === "audio" && props.currentFile}>
                    <AudioScope bytes={props.currentFile!.bytes} />
                    <div class="decoding-instrument__audio-controls">
                      <button
                        class="decoding-instrument__action"
                        disabled={props.isPlaying}
                        onClick={props.onPlay}
                        type="button"
                      >
                        {props.isPlaying ? "播放中…" : "▶ 播放声音"}
                      </button>
                      <button
                        class="decoding-instrument__quiet"
                        disabled={!props.isPlaying}
                        onClick={props.onStop}
                        type="button"
                      >
                        停止
                      </button>
                      <button
                        aria-pressed={props.muted ? "true" : "false"}
                        class="decoding-instrument__quiet"
                        onClick={props.onToggleMute}
                        type="button"
                      >
                        {props.muted ? "已静音" : "静音"}
                      </button>
                    </div>
                    <Show when={!props.currentVerifiedCorrect}>
                      <p class="decoding-instrument__wrong-hint">
                        按声音读取这段字节只会得到噪声，但波形和长度仍然提示了真实格式。
                      </p>
                    </Show>
                    <Show when={props.audioError}>
                      {(error) => (
                        <p class="decoding-instrument__audio-error" role="alert">
                          {error()}
                        </p>
                      )}
                    </Show>
                  </Show>
                  <Show when={!props.currentVerifiedCorrect}>
                    <p class="decoding-instrument__wrong-hint" aria-live="polite">
                      {props.currentFile
                        ? wrongDecoderHint(props.currentFile.bytes, readout().decoder)
                        : ""}
                    </p>
                    <p class="decoding-instrument__retry-copy">
                      改一个标签再按「验证读取」，不用重看整张表。
                    </p>
                  </Show>
                  <Show when={props.currentVerifiedCorrect}>
                    <div class="decoding-instrument__adopt-row">
                      <button
                        class="decoding-instrument__action"
                        onClick={() => {
                          adopt(readout().decoder);
                        }}
                        type="button"
                      >
                        {props.fileAdopted ? "已采用此读法 ✓" : "采用这个读法"}
                      </button>
                      <Show when={props.fileAdopted}>
                        <span>证据已钉入，换下一份文件</span>
                      </Show>
                    </div>
                  </Show>
                </>
              )}
            </Show>
          </div>
        </Show>

        <Show when={props.stage?.index === 5 && props.manualPixels}>
          {(pixels) => (
            <div class="decoding-instrument__pixel-output decoding-instrument__pixel-output--xray">
              <PixelCanvas
                ariaLabel="猫图位平面 X 光（点击像素查看 8 像素二进制）"
                grid={false}
                onPixelClick={(index) => props.onFocus?.(pixelFocus(index, "X 光像素"))}
                pixelSize={Math.max(
                  3,
                  Math.floor(288 / Math.max(pixels().length, pixels()[0]?.length ?? 1)),
                )}
                pixels={pixels()}
                selectedPixel={props.selectedPixelIndex}
              />
              <p>{props.xrayFeedback}</p>
              <Show when={props.selectedPixelReadout}>
                {(pixel) => (
                  <p class="decoding-instrument__pixel-readout" aria-live="polite">
                    已透视像素 #{pixel().index} · ({pixel().x}, {pixel().y}) · 当前{" "}
                    {props.controls.channel.toUpperCase()} 通道的 LSB 正在顶部拼字节
                  </p>
                )}
              </Show>
              <Show
                when={(() => {
                  const result = props.output?.lastRun;
                  return result && "text" in result ? result.text : null;
                })()}
              >
                {(text) => (
                  <p class="decoding-instrument__secret" aria-live="polite">
                    <span>提取出的密文</span>
                    <code>{text()}</code>
                  </p>
                )}
              </Show>
            </div>
          )}
        </Show>

        <Show
          when={(() => {
            const current = props.payload;
            return props.stage?.index === 6 && current?.kind === "repair" ? current : null;
          })()}
        >
          {(currentPayload) => (
            <div class="decoding-instrument__repair-grid">
              <For each={props.repairFrames}>
                {(pixels, index) => {
                  const sample = () => currentPayload().samples[index()];
                  const focused = () => props.focus?.sampleIndex === index();
                  const repaired = () => {
                    const result = props.output?.lastRun;
                    return result && "images" in result && result.images[index()] && sample()
                      ? pixelDiffCount(result.images[index()], decodeBmp(sample().bytes)) === 0
                      : false;
                  };
                  const faultId = () => sample()?.id ?? "offset";
                  const height = () => sample()?.height ?? 0;
                  const offset = () => (sample() ? readBmpPixelOffset(sample()!.bytes) : 0);
                  const header = () =>
                    sample()
                      ? `width = ${sample()!.width}, height = ${
                          height() > 0 ? `+${height()}` : height()
                        }, offset = ${offset()}`
                      : "";
                  let figureEl: HTMLElement | undefined;
                  createEffect(focused, (isFocused) => {
                    if (isFocused) {
                      figureEl?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
                    }
                  });
                  return (
                    <figure
                      aria-current={focused() ? "true" : undefined}
                      aria-label={`${faultCopy[faultId()]}预览`}
                      class={`${repaired() ? "is-repaired" : ""}${focused() ? " is-focused" : ""}`}
                      ref={(element) => {
                        figureEl = element;
                      }}
                    >
                      <PixelCanvas
                        ariaLabel={`${faultCopy[faultId()]}预览`}
                        grid={false}
                        pixelSize={12}
                        pixels={pixels}
                      />
                      <figcaption>
                        <strong>
                          {String(index() + 1).padStart(2, "0")} ·{" "}
                          {repaired() ? "猫图已修复 ✓" : faultCopy[faultId()]}
                        </strong>
                        <span>{header()}</span>
                      </figcaption>
                    </figure>
                  );
                }}
              </For>
            </div>
          )}
        </Show>

        <Show when={props.stage?.index !== 6 && props.output?.runError}>
          {(error) => (
            <p class="decoding-instrument__error" role="alert">
              代码没有跑通：{error()}
            </p>
          )}
        </Show>
      </section>
    </MobileStickyPreview>
  );
}
