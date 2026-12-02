import { createUniqueId, For, Show } from "solid-js";
import { LabeledSlider } from "../../../shared/ui/LabeledSlider";
import type { DecodingLabViewModel } from "../controller/viewModel.ts";
import type { DecoderChoice, DecodingControls, LabFile } from "../domain/protocol.ts";
import type { DecodingStageDef } from "../domain/stages.ts";
import { labelOf } from "../domain/fileFingerprint.ts";
import { pixelFocus, rangeFocus, type DecodingFocus } from "./decodingFocus.ts";

const DECODERS: { id: DecoderChoice; title: string; mark: string }[] = [
  { id: "text", title: "文字", mark: "TXT" },
  { id: "image", title: "图像", mark: "IMG" },
  { id: "audio", title: "声音", mark: "PCM" },
];

type Props = {
  stage: DecodingStageDef | null;
  stageClue: string | null;
  controls: DecodingControls;
  output: DecodingLabViewModel["output"];
  files: LabFile[];
  fileIndex: number;
  verdicts: DecodingLabViewModel["verdicts"];
  currentFile: LabFile | undefined;
  currentPrediction: DecoderChoice | null;
  currentVerified: DecoderChoice | null;
  currentVerifiedCorrect: boolean;
  verifyNotice: string | null;
  hiddenSignal: string | null;
  onSetControls: (patch: Partial<DecodingControls>) => void;
  onSelectFile: (index: number) => void;
  onSelectPrediction: (decoder: DecoderChoice) => void;
  onVerify: () => void;
  onFocus?: (focus: DecodingFocus) => void;
};

export function ForensicControls(props: Props) {
  const controlId = createUniqueId();
  const set = (patch: Partial<DecodingControls>) => props.onSetControls(patch);

  return (
    <div class="decoding-instrument__controls">
      <Show when={props.stageClue}>
        {(clue) => (
          <aside aria-label="侦探线索" class="decoding-instrument__case-clue">
            <span>侦探线索</span>
            <p>{clue()}</p>
          </aside>
        )}
      </Show>
      <Show when={props.stage?.index === 1}>
        <div class="decoding-instrument__group">
          <p class="decoding-instrument__eyebrow">字符表 / CHAR TABLE</p>
          <h2>把数字拧回字符</h2>
          <LabeledSlider
            class="decoding-instrument__slider"
            label="字符偏移"
            max={26}
            min={-26}
            onChange={(shift) => set({ shift })}
            quickLabel="字符偏移快捷值"
            quickValues={[
              { label: "-13", value: -13 },
              { label: "0", value: 0 },
              { label: "+13", value: 13 },
            ]}
            step={1}
            value={props.controls.shift}
            valueText={`${props.controls.shift > 0 ? "+" : ""}${props.controls.shift}`}
          >
            <small class="decoding-instrument__slider-note">ASCII 字符表 · A–Z</small>
          </LabeledSlider>
        </div>
      </Show>

      <Show when={props.stage?.index === 2}>
        <div class="decoding-instrument__group">
          <p class="decoding-instrument__eyebrow">位流 / BIT STREAM</p>
          <h2>找回分组边界</h2>
          <div aria-label="字节分组长度" class="decoding-instrument__segmented">
            <For each={[5, 6, 7, 8] as const}>
              {(size) => (
                <button
                  aria-pressed={props.controls.groupSize === size ? "true" : "false"}
                  onClick={() => set({ groupSize: size })}
                  type="button"
                >
                  {size}-bit
                </button>
              )}
            </For>
          </div>
          <div aria-label="位序" class="decoding-instrument__segmented">
            <button
              aria-pressed={props.controls.bitOrder === "msb" ? "true" : "false"}
              onClick={() => set({ bitOrder: "msb" })}
              type="button"
            >
              高位先读
            </button>
            <button
              aria-pressed={props.controls.bitOrder === "lsb" ? "true" : "false"}
              onClick={() => set({ bitOrder: "lsb" })}
              type="button"
            >
              低位先读
            </button>
          </div>
          <LabeledSlider
            class="decoding-instrument__slider"
            label="起始位偏移"
            max={7}
            min={0}
            onChange={(bitOffset) => set({ bitOffset })}
            quickLabel="起始位偏移快捷值"
            quickValues={[
              { label: "0 bit", value: 0 },
              { label: "1 bit", value: 1 },
              { label: "7 bit", value: 7 },
            ]}
            step={1}
            suffix=" bit"
            value={props.controls.bitOffset}
          />
        </div>
      </Show>

      <Show when={props.stage?.index === 3}>
        <div class="decoding-instrument__group">
          <p class="decoding-instrument__eyebrow">BMP 显影 / LIVE DECODE</p>
          <h2>调整到猫图成形</h2>
          <LabeledSlider
            class="decoding-instrument__slider"
            label={
              <>
                Width<span aria-hidden="true"> · 每行像素</span>
              </>
            }
            max={32}
            min={1}
            onChange={(width) => set({ width })}
            quickLabel="Width 快捷值"
            quickValues={[
              { label: "8", value: 8 },
              { label: "16", value: 16 },
              { label: "24", value: 24 },
            ]}
            step={1}
            suffix=" px"
            value={props.controls.width}
          />
          <LabeledSlider
            class="decoding-instrument__slider"
            label={
              <>
                Offset<span aria-hidden="true"> · 数据起点</span>
              </>
            }
            max={96}
            min={0}
            onChange={(offset) => set({ offset })}
            quickLabel="Offset 快捷值"
            quickValues={[
              { label: "0", value: 0 },
              { label: "10", value: 10 },
              { label: "54", value: 54 },
              { label: "96", value: 96 },
            ]}
            step={1}
            suffix=" byte"
            value={props.controls.offset}
          />
          <label class="field-select decoding-instrument__select" for={`${controlId}-colors`}>
            <span>颜色通道</span>
            <select
              aria-label="颜色通道"
              id={`${controlId}-colors`}
              onChange={(event) => set({ channels: event.currentTarget.value as "rgb" | "bgr" })}
              value={props.controls.channels}
            >
              <option value="rgb">RGB · 红绿蓝</option>
              <option value="bgr">BGR · 蓝绿红</option>
            </select>
          </label>
          <label class="decoding-instrument__toggle" for={`${controlId}-rows`}>
            <input
              checked={props.controls.bottomUp}
              id={`${controlId}-rows`}
              onChange={(event) => set({ bottomUp: event.currentTarget.checked })}
              type="checkbox"
            />
            从底部开始存行
          </label>
          <Show when={props.output?.pixelDiff === 0}>
            <div class="decoding-instrument__rule">
              <span>刚才的读法，交给代码就是</span>
              <pre>
                <code>{`width, offset = ${props.controls.width}, ${props.controls.offset}\nrgb = data[i:i + 3][::-1]\npixels.reverse()`}</code>
              </pre>
            </div>
          </Show>
        </div>
      </Show>

      <Show when={props.stage?.index === 4}>
        <div class="decoding-instrument__group decoding-instrument__group--files">
          <p class="decoding-instrument__eyebrow">文件法医 / FILE FORENSICS</p>
          <h2>先看字节，再验证读取</h2>
          <div aria-label="选择证据文件" class="decoding-instrument__file-tabs">
            <For each={props.files}>
              {(file, index) => (
                <button
                  aria-pressed={props.fileIndex === index() ? "true" : "false"}
                  onClick={() => {
                    props.onSelectFile(index());
                    props.onFocus?.(
                      rangeFocus(0, Math.min(128, file.bytes.length), file.id, {
                        sampleIndex: index(),
                      }),
                    );
                  }}
                  type="button"
                >
                  <span>{String(index() + 1).padStart(2, "0")}</span>
                  {file.id}
                  <Show when={props.verdicts[index()]}>
                    <span aria-label="已采用">✓</span>
                  </Show>
                </button>
              )}
            </For>
          </div>
          <p class="decoding-instrument__clue">{props.currentFile?.meta}</p>
          <div class="decoding-instrument__phase">
            <span>阶段一 · 贴标签</span>
            <small>{props.currentFile?.bytes.length.toLocaleString() ?? 0} 字节</small>
          </div>
          <div
            aria-label={`${props.currentFile?.id ?? "当前文件"} 预测标签`}
            class="decoding-instrument__prediction-tabs"
            role="group"
          >
            <For each={DECODERS}>
              {(item) => (
                <button
                  aria-pressed={props.currentPrediction === item.id ? "true" : "false"}
                  onClick={() => props.onSelectPrediction(item.id)}
                  type="button"
                >
                  <small>{item.mark}</small>
                  {item.title}
                </button>
              )}
            </For>
          </div>
          <p class="decoding-instrument__prediction-copy">
            {props.currentPrediction
              ? `你判断它是 ${labelOf(props.currentPrediction)}。贴好标签后，真正接上解码器看产物。`
              : "先看上方三种字节指纹：可见字符、RGB 色块、128 中线波形。"}
          </p>
          <div class="decoding-instrument__verify-row">
            <button
              class="decoding-instrument__verify-button"
              onClick={props.onVerify}
              type="button"
            >
              验证读取 / 接入解码器
            </button>
            <span class="decoding-instrument__phase-badge">阶段二 · 验证</span>
          </div>
          <Show when={props.verifyNotice}>
            {(notice) => (
              <p class="decoding-instrument__verify-note" role="alert">
                {notice()}
              </p>
            )}
          </Show>
          <Show when={props.currentVerified}>
            {(decoder) => (
              <p
                class={`decoding-instrument__verify-state ${
                  props.currentVerifiedCorrect ? "is-correct" : "is-wrong"
                }`}
                role="status"
              >
                {props.currentVerifiedCorrect
                  ? `已接入 ${labelOf(decoder())}，判断正确`
                  : `已接入 ${labelOf(decoder())}，产物告诉你哪里不对`}
              </p>
            )}
          </Show>
        </div>
      </Show>

      <Show when={props.stage?.index === 5}>
        <div class="decoding-instrument__group">
          <p class="decoding-instrument__eyebrow">X-RAY / BIT PLANE</p>
          <h2>把光线降到最低位</h2>
          <LabeledSlider
            class="decoding-instrument__slider"
            label="位平面"
            max={7}
            min={0}
            onChange={(bitPlane) => set({ bitPlane })}
            quickLabel="位平面快捷值"
            quickValues={[
              { label: "LSB", value: 0 },
              { label: "Bit 1", value: 1 },
              { label: "Bit 7", value: 7 },
            ]}
            step={1}
            value={props.controls.bitPlane}
            valueText={`Bit ${props.controls.bitPlane}${
              props.controls.bitPlane === 0 ? " · LSB" : ""
            }`}
          />
          <fieldset class="decoding-instrument__channels">
            <legend>通道滤镜</legend>
            <For each={["r", "g", "b"] as const}>
              {(channel) => (
                <button
                  aria-pressed={props.controls.channel === channel ? "true" : "false"}
                  onClick={() => set({ channel })}
                  type="button"
                >
                  {channel.toUpperCase()}
                </button>
              )}
            </For>
          </fieldset>
          <button
            class="decoding-instrument__probe-button"
            onClick={() => props.onFocus?.(pixelFocus(0, "前 8 个像素"))}
            type="button"
          >
            透视前 8 个像素 →
          </button>
          <p class="decoding-instrument__microcopy">
            点猫图任意像素，顶部字节流会展开这一组 8 个像素的 R / G / B 二进制。
          </p>
          <Show when={props.hiddenSignal}>
            <p class="decoding-instrument__clue">
              字形浮出来了。把这条线索交给 Python，一次读完整段密文。
            </p>
            <button
              class="decoding-instrument__link"
              onClick={() => set({ extraction: true })}
              type="button"
            >
              切换到批量提取 →
            </button>
          </Show>
        </div>
      </Show>

      <Show when={props.stage?.index === 6}>
        <div class="decoding-instrument__group decoding-instrument__group--repair">
          <p class="decoding-instrument__eyebrow">BATCH REPAIR / E-01</p>
          <h2>三张损坏的猫图，交给 decoder</h2>
          <p class="decoding-instrument__clue">
            右侧代码有 3
            块高亮插槽。每改对一个参数，对应的猫图就会立刻恢复。先看卡片上的文件头线索。
          </p>
        </div>
      </Show>

      <Show when={props.stage?.index === 1 || props.stage?.index === 2}>
        <p class="decoding-instrument__microcopy">
          {props.stage?.index === 2
            ? "完整英文句子里有空格。先找到让空格稳定出现的分组边界，再检查每个字节的读法。"
            : "每次只挪一格，观察乱码里是否开始出现认识的词。"}
        </p>
      </Show>
    </div>
  );
}
