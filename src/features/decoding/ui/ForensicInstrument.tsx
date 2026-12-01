import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  onCleanup,
  Show,
} from "solid-js";
import { decodeBmp, pixelDiffCount, readBmpPixelOffset, type PixelMatrix } from "../domain/bmp.ts";
import {
  AUDIO_SAMPLE_RATE,
  audioFingerprint,
  audioSamples,
  decodeFile,
  repairFaultPixels,
} from "../domain/forensics.ts";
import { classifyFileBytes, labelOf, wrongDecoderHint } from "../domain/fileFingerprint.ts";
import type { DecoderChoice, DecodingControls } from "../domain/protocol.ts";
import type { DecodingLabActions, DecodingLabViewModel } from "../controller/viewModel.ts";
import { LabeledSlider } from "../../../shared/ui/LabeledSlider";
import { MobileStickyPreview } from "../../../shared/ui/MobileStickyPreview";
import { pixelFocus, rangeFocus, type DecodingFocus } from "./decodingFocus.ts";
import { PixelCanvas } from "./PixelCanvas.tsx";
import "./decoding-controls.css";

type Props = {
  model: DecodingLabViewModel;
  actions: DecodingLabActions;
  focus?: DecodingFocus;
  onFocus?: (focus: DecodingFocus) => void;
};

const DECODERS: { id: DecoderChoice; title: string; mark: string }[] = [
  { id: "text", title: "文字", mark: "TXT" },
  { id: "image", title: "图像", mark: "IMG" },
  { id: "audio", title: "声音", mark: "PCM" },
];

const faultCopy: Record<string, string> = {
  offset: "像素起点读错 · 噪点猫",
  channels: "颜色通道读反 · 蓝精灵猫",
  height: "行序读反 · 倒挂猫",
};

const CHANNEL_INDEX = { r: 0, g: 1, b: 2 } as const;

function hiddenTextAtChannel(pixels: PixelMatrix, channelIndex: number): string | null {
  const flat = pixels.flat();
  const values: number[] = [];
  for (let i = 0; i + 7 < flat.length; i += 8) {
    let value = 0;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value * 2 + (flat[i + bit][channelIndex] & 1);
    }
    values.push(value);
  }
  const length = values[0] ?? 0;
  if (length < 6 || length > 100 || length >= values.length) return null;
  const codes = values.slice(1, length + 1);
  if (!codes.every((code) => code >= 32 && code <= 126)) return null;
  const text = codes.map((code) => String.fromCharCode(code)).join("");
  return /^[A-Z0-9 ]+$/.test(text) && text.includes(" ") ? text : null;
}

function AudioScope(props: { bytes: number[] }) {
  const samples = createMemo(() => audioSamples(props.bytes));
  const waveform = createMemo(() => {
    const data = samples();
    if (data.length === 0) return "";
    const width = 320;
    const height = 72;
    const points = Array.from({ length: Math.min(120, data.length) }, (_, i) => {
      const index = Math.floor(
        (i / Math.max(1, Math.min(120, data.length) - 1)) * (data.length - 1),
      );
      const x = (i / Math.max(1, Math.min(120, data.length) - 1)) * width;
      const y = height / 2 - data[index] * 120;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return points.join(" ");
  });

  return (
    <div class="decoding-scope">
      <svg aria-label="字节采样波形" class="decoding-scope__wave" role="img" viewBox="0 0 320 72">
        <line x1="0" x2="320" y1="36" y2="36" />
        <polyline points={waveform()} />
      </svg>
      <div class="decoding-scope__caption">
        <span>8-bit PCM · {samples().length.toLocaleString()} samples</span>
        <code>
          指纹 {audioFingerprint(props.bytes)[1].toString(16).toUpperCase()} · {AUDIO_SAMPLE_RATE}{" "}
          Hz
        </code>
      </div>
      <p class="decoding-scope__transcript">
        波形与采样指纹用于识别这段声音；播放由你点击开始，音量上限固定。
      </p>
    </div>
  );
}

export function ForensicInstrument(props: Props) {
  const controlId = createUniqueId();
  const stage = () => props.model.stage;
  const payload = () => props.model.payload;
  const controls = () => props.model.controls;
  const output = () => props.model.output;
  const stageClue = () => {
    const current = stage();
    return current && "clue" in current && typeof current.clue === "string" ? current.clue : null;
  };
  const [fileIndex, setFileIndex] = createSignal(0);
  const [predictions, setPredictions] = createSignal<(DecoderChoice | null)[]>([null, null, null]);
  const [verifiedDecoders, setVerifiedDecoders] = createSignal<(DecoderChoice | null)[]>([
    null,
    null,
    null,
  ]);
  const [verifyNotice, setVerifyNotice] = createSignal<string | null>(null);
  const [isPlaying, setIsPlaying] = createSignal(false);
  const [muted, setMuted] = createSignal(false);
  const [audioError, setAudioError] = createSignal<string | null>(null);

  let audioContext: AudioContext | undefined;
  let audioSource: AudioBufferSourceNode | undefined;
  let audioGain: GainNode | undefined;

  const stopPlayback = () => {
    const source = audioSource;
    const context = audioContext;
    audioSource = undefined;
    audioGain = undefined;
    audioContext = undefined;
    setIsPlaying(false);
    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // A source may already have stopped naturally.
      }
    }
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
  };

  const playCurrentFile = () => {
    const currentPayload = payload();
    if (currentPayload?.kind !== "files") return;
    const file = currentPayload.files[fileIndex()];
    if (!file || currentVerified() !== "audio") return;
    stopPlayback();
    setAudioError(null);
    const failPlayback = () => {
      stopPlayback();
      setAudioError("声音未能启动，再点一次播放；也可按波形与采样指纹鉴定。");
    };
    try {
      // Let the device choose a supported output rate; the PCM buffer keeps its
      // original rate and Web Audio resamples it for playback.
      const context = new AudioContext();
      audioContext = context;
      const values = audioSamples(file.bytes);
      const buffer = context.createBuffer(1, values.length, AUDIO_SAMPLE_RATE);
      buffer.copyToChannel(new Float32Array(values), 0);
      const source = context.createBufferSource();
      audioSource = source;
      const gain = context.createGain();
      audioGain = gain;
      source.buffer = buffer;
      gain.gain.value = muted() ? 0 : 0.55;
      source.connect(gain);
      gain.connect(context.destination);
      source.onended = () => {
        if (audioSource !== source) return;
        audioSource = undefined;
        audioGain = undefined;
        audioContext = undefined;
        setIsPlaying(false);
        if (context.state !== "closed") void context.close().catch(() => undefined);
      };
      setIsPlaying(true);
      void context
        .resume()
        .then(() => {
          if (audioSource === source) source.start();
        })
        .catch(() => {
          if (audioSource === source) failPlayback();
        });
    } catch {
      failPlayback();
    }
  };

  const set = (patch: Partial<DecodingControls>) => props.actions.setControls(patch);
  const files = createMemo(() => {
    const value = payload();
    return value?.kind === "files" ? value.files : [];
  });
  const currentFile = createMemo(() => files()[fileIndex()]);
  const currentPrediction = createMemo(() => predictions()[fileIndex()] ?? null);
  const currentVerified = createMemo(() => verifiedDecoders()[fileIndex()] ?? null);
  const decodedProduct = createMemo(() => {
    const file = currentFile();
    const decoder = currentVerified();
    return file && decoder ? decodeFile(file.bytes, decoder) : null;
  });
  const fileAdopted = createMemo(() => {
    const verdict = props.model.verdicts[fileIndex()];
    const readout = decodedProduct();
    if (!verdict || !readout || verdict.decoder !== readout.decoder) return false;
    return JSON.stringify(verdict) === JSON.stringify(readout);
  });
  const currentTruth = createMemo(() => {
    const file = currentFile();
    return file ? classifyFileBytes(file.bytes) : null;
  });
  const currentVerifiedCorrect = createMemo(
    () => currentVerified() !== null && currentVerified() === currentTruth(),
  );
  createEffect(
    () => props.focus?.sampleIndex,
    (sampleIndex) => {
      if (stage()?.index === 4 && sampleIndex !== undefined && sampleIndex !== fileIndex()) {
        setFileIndex(sampleIndex);
      }
    },
  );

  // Solid 2 effects rerun on any upstream invalidation; memo equality keeps
  // draft saves and adoption updates from interrupting the same sample.
  const playbackKey = createMemo(
    () =>
      `${stage()?.index ?? ""}:${fileIndex()}:${currentVerified() ?? ""}:${
        currentPrediction() ?? ""
      }`,
  );
  createEffect(playbackKey, () => stopPlayback());
  onCleanup(stopPlayback);

  const updatePrediction = (decoder: DecoderChoice) => {
    const index = fileIndex();
    if (currentPrediction() === decoder) return;
    const invalidatesAdoptedVerdict =
      Boolean(props.model.verdicts[index]) || currentVerifiedCorrect();
    setPredictions((previous) => previous.map((value, at) => (at === index ? decoder : value)));
    setVerifiedDecoders((previous) => previous.map((value, at) => (at === index ? null : value)));
    setVerifyNotice(null);
    setAudioError(null);
    if (invalidatesAdoptedVerdict) props.actions.setVerdict(index, null);
  };

  const verifyCurrentFile = () => {
    const file = currentFile();
    const decoder = currentPrediction();
    if (!file) return;
    if (!decoder) {
      setVerifyNotice("先给这个文件贴一个标签，再通电接入解码器。");
      return;
    }
    const index = fileIndex();
    setVerifiedDecoders((previous) =>
      previous.map((value, at) => (at === index ? decoder : value)),
    );
    setVerifyNotice(null);
    if (decoder === classifyFileBytes(file.bytes)) {
      props.actions.setVerdict(index, decodeFile(file.bytes, decoder));
    }
  };

  let restoredStageFourKey = "";
  createEffect(
    () => ({
      index: stage()?.index,
      fileList: files(),
      verdicts: props.model.verdicts,
    }),
    ({ index, fileList, verdicts }) => {
      if (index !== 4) {
        setPredictions([null, null, null]);
        setVerifiedDecoders([null, null, null]);
        setVerifyNotice(null);
        restoredStageFourKey = "";
        return;
      }
      const key = `${index}:${fileList.length}`;
      if (!fileList.length || restoredStageFourKey === key) return;
      restoredStageFourKey = key;
      const saved = verdicts.slice(0, fileList.length).map((verdict) => verdict?.decoder ?? null);
      if (saved.some(Boolean)) {
        setPredictions(saved);
        setVerifiedDecoders(saved);
      }
    },
  );

  const manualPixels = createMemo(() => {
    const currentPayload = payload();
    if (stage()?.index === 3 && currentPayload?.kind === "bmp") {
      return output()?.lastRun && "pixels" in output()!.lastRun!
        ? (output()!.lastRun as { pixels: PixelMatrix }).pixels
        : null;
    }
    if (stage()?.index === 5 && currentPayload?.kind === "bmp") {
      return output()?.planePixels ?? null;
    }
    return null;
  });
  const targetDiff = createMemo(() => {
    const pixels = manualPixels();
    const expected = output()?.targetPixels;
    return stage()?.index === 3 && pixels && expected ? pixelDiffCount(pixels, expected) : null;
  });
  const bmpFeedback = createMemo(() => {
    const currentPayload = payload();
    if (stage()?.index !== 3 || currentPayload?.kind !== "bmp") return "";
    if (targetDiff() === 0) return "猫回来了。你修好的是读法，一个字节没改。";
    if (controls().offset === 0) return "最上面那层杂色不属于图像；像素起点要从文件头里找。";
    if (controls().width === 16) return "雪花还是连成片；每行到底该装多少个像素？";
    if (!controls().bottomUp) return "轮廓出现了，但这只猫在倒立。";
    if (controls().channels === "rgb") return "形状和方向对了，颜色却像换了一只猫。";
    return "还差一点；让起点、宽度、方向与颜色同时服从文件头。";
  });
  const hiddenSignal = createMemo(() => {
    const currentPayload = payload();
    if (stage()?.index !== 5 || currentPayload?.kind !== "bmp" || controls().bitPlane !== 0) {
      return null;
    }
    return hiddenTextAtChannel(decodeBmp(currentPayload.bytes), CHANNEL_INDEX[controls().channel]);
  });
  const selectedPixelIndex = createMemo(() => {
    const current = props.focus;
    if (!current) return null;
    return current.kind === "pixel" ? current.pixelIndex : (current.pixelIndex ?? null);
  });
  const selectedPixelReadout = createMemo(() => {
    const index = selectedPixelIndex();
    const currentPayload = payload();
    if (index === null || currentPayload?.kind !== "bmp") return null;
    const matrix = decodeBmp(currentPayload.bytes);
    const width = matrix[0]?.length ?? 0;
    const rgb = matrix[Math.floor(index / Math.max(1, width))]?.[index % Math.max(1, width)];
    if (!rgb) return null;
    return {
      index,
      x: index % width,
      y: Math.floor(index / width),
      rgb,
    };
  });
  const xrayFeedback = createMemo(() => {
    if (hiddenSignal()) return "隐藏字形浮出来了。把刚才看到的通道交给 Python，批量读完密文。";
    if (controls().bitPlane === 0) return "这一层只有噪点，换一个通道继续扫。";
    return "位平面下降时，猫的细节正在消失；找到真正藏着字的那一层和通道。";
  });
  const repairFrames = createMemo(() => {
    const currentPayload = payload();
    if (currentPayload?.kind !== "repair") return [];
    const result = output()?.lastRun;
    if (result && "images" in result) return result.images;
    return currentPayload.samples.map((sample) => {
      return repairFaultPixels(sample.bytes, sample.id);
    });
  });
  const outputSummary = () => {
    const index = stage()?.index;
    const result = output()?.lastRun;
    if (output()?.runError) return "运行失败 · 展开查看错误";
    if (index === 1 || index === 2) {
      const text = result && "text" in result ? result.text : "等待读取…";
      return (
        <>
          <span class="decoding-output-summary-label">当前读法</span>
          <code class="decoding-output-summary-value">{text}</code>
        </>
      );
    }
    if (index === 3) {
      return targetDiff() === null
        ? "等待解码像素"
        : targetDiff() === 0
          ? "SIGNAL LOCKED · 0 px misaligned"
          : `${targetDiff()} px misaligned · ${controls().width}px 宽 · offset ${controls().offset}`;
    }
    if (index === 4) {
      return `${currentFile()?.id ?? "当前文件"} · ${
        currentVerified()
          ? `${labelOf(currentVerified()!)} 已接入`
          : currentPrediction()
            ? `${labelOf(currentPrediction()!)} · 待通电`
            : "尚未贴标签"
      }`;
    }
    if (index === 5) {
      return `${controls().channel.toUpperCase()} 通道 · BIT ${controls().bitPlane}${
        hiddenSignal() ? ` · 已发现 ${hiddenSignal()}` : ""
      }`;
    }
    return result && "images" in result ? "三张图像已返回" : "等待 batch repair";
  };

  return (
    <section aria-label="取证操作台" class="decoding-instrument">
      <div class="decoding-instrument__controls">
        <Show when={stageClue()}>
          {(clue) => (
            <aside aria-label="侦探线索" class="decoding-instrument__case-clue">
              <span>侦探线索</span>
              <p>{clue()}</p>
            </aside>
          )}
        </Show>
        <Show when={stage()?.index === 1}>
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
              value={controls().shift}
              valueText={`${controls().shift > 0 ? "+" : ""}${controls().shift}`}
            >
              <small class="decoding-instrument__slider-note">ASCII 字符表 · A–Z</small>
            </LabeledSlider>
          </div>
        </Show>

        <Show when={stage()?.index === 2}>
          <div class="decoding-instrument__group">
            <p class="decoding-instrument__eyebrow">位流 / BIT STREAM</p>
            <h2>找回分组边界</h2>
            <div aria-label="字节分组长度" class="decoding-instrument__segmented">
              <For each={[5, 6, 7, 8] as const}>
                {(size) => (
                  <button
                    aria-pressed={controls().groupSize === size ? "true" : "false"}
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
                aria-pressed={controls().bitOrder === "msb" ? "true" : "false"}
                onClick={() => set({ bitOrder: "msb" })}
                type="button"
              >
                高位先读
              </button>
              <button
                aria-pressed={controls().bitOrder === "lsb" ? "true" : "false"}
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
              value={controls().bitOffset}
            />
          </div>
        </Show>

        <Show when={stage()?.index === 3}>
          <div class="decoding-instrument__group">
            <p class="decoding-instrument__eyebrow">BMP 显影 / LIVE DECODE</p>
            <h2>让雪花对齐成猫</h2>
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
              value={controls().width}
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
              value={controls().offset}
            />
            <label class="field-select decoding-instrument__select" for={`${controlId}-colors`}>
              <span>颜色通道</span>
              <select
                aria-label="颜色通道"
                id={`${controlId}-colors`}
                onChange={(event) => set({ channels: event.currentTarget.value as "rgb" | "bgr" })}
                value={controls().channels}
              >
                <option value="rgb">RGB · 红绿蓝</option>
                <option value="bgr">BGR · 蓝绿红</option>
              </select>
            </label>
            <label class="decoding-instrument__toggle" for={`${controlId}-rows`}>
              <input
                checked={controls().bottomUp}
                id={`${controlId}-rows`}
                onChange={(event) => set({ bottomUp: event.currentTarget.checked })}
                type="checkbox"
              />
              从底部开始存行
            </label>
            <Show when={output()?.pixelDiff === 0}>
              <div class="decoding-instrument__rule">
                <span>刚才的读法，交给代码就是</span>
                <pre>
                  <code>{`width, offset = ${controls().width}, ${controls().offset}\nrgb = data[i:i + 3][::-1]\npixels.reverse()`}</code>
                </pre>
              </div>
            </Show>
          </div>
        </Show>

        <Show when={stage()?.index === 4}>
          <div class="decoding-instrument__group decoding-instrument__group--files">
            <p class="decoding-instrument__eyebrow">文件法医 / FILE FORENSICS</p>
            <h2>先看字节，再通电</h2>
            <div aria-label="选择证据文件" class="decoding-instrument__file-tabs">
              <For each={files()}>
                {(file, index) => (
                  <button
                    aria-pressed={fileIndex() === index() ? "true" : "false"}
                    onClick={() => {
                      setFileIndex(index());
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
                    <Show when={props.model.verdicts[index()]}>
                      <span aria-label="已采用">✓</span>
                    </Show>
                  </button>
                )}
              </For>
            </div>
            <p class="decoding-instrument__clue">{currentFile()?.meta}</p>
            <div class="decoding-instrument__phase">
              <span>阶段一 · 贴标签</span>
              <small>{currentFile()?.bytes.length.toLocaleString() ?? 0} 字节</small>
            </div>
            <div
              aria-label={`${currentFile()?.id ?? "当前文件"} 预测标签`}
              class="decoding-instrument__prediction-tabs"
              role="group"
            >
              <For each={DECODERS}>
                {(item) => (
                  <button
                    aria-pressed={currentPrediction() === item.id ? "true" : "false"}
                    onClick={() => updatePrediction(item.id)}
                    type="button"
                  >
                    <small>{item.mark}</small>
                    {item.title}
                  </button>
                )}
              </For>
            </div>
            <p class="decoding-instrument__prediction-copy">
              {currentPrediction()
                ? `你判断它是 ${labelOf(currentPrediction()!)}。贴好标签后，真正接上解码器看产物。`
                : "先看上方三种字节指纹：可见字符、RGB 色块、128 中线波形。"}
            </p>
            <div class="decoding-instrument__verify-row">
              <button
                class="decoding-instrument__verify-button"
                onClick={verifyCurrentFile}
                type="button"
              >
                通电验证 / 接入解码器
              </button>
              <span class="decoding-instrument__phase-badge">阶段二 · 验证</span>
            </div>
            <Show when={verifyNotice()}>
              {(notice) => (
                <p class="decoding-instrument__verify-note" role="alert">
                  {notice()}
                </p>
              )}
            </Show>
            <Show when={currentVerified()}>
              {(decoder) => (
                <p
                  class={`decoding-instrument__verify-state ${
                    currentVerifiedCorrect() ? "is-correct" : "is-wrong"
                  }`}
                  role="status"
                >
                  {currentVerifiedCorrect()
                    ? `已接入 ${labelOf(decoder())}，判断正确`
                    : `已接入 ${labelOf(decoder())}，产物告诉你哪里不对`}
                </p>
              )}
            </Show>
          </div>
        </Show>

        <Show when={stage()?.index === 5}>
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
              value={controls().bitPlane}
              valueText={`Bit ${controls().bitPlane}${controls().bitPlane === 0 ? " · LSB" : ""}`}
            />
            <fieldset class="decoding-instrument__channels">
              <legend>通道滤镜</legend>
              <For each={["r", "g", "b"] as const}>
                {(channel) => (
                  <button
                    aria-pressed={controls().channel === channel ? "true" : "false"}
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
            <Show when={hiddenSignal()}>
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

        <Show when={stage()?.index === 6}>
          <div class="decoding-instrument__group decoding-instrument__group--repair">
            <p class="decoding-instrument__eyebrow">BATCH REPAIR / E-01</p>
            <h2>三只病猫，交给 decoder</h2>
            <p class="decoding-instrument__clue">
              右侧代码有 3
              块高亮插槽。每换对一块芯片，对应病猫就会立刻恢复；先看卡片上的文件头线索。
            </p>
          </div>
        </Show>

        <Show when={stage()?.index === 1 || stage()?.index === 2}>
          <p class="decoding-instrument__microcopy">
            {stage()?.index === 2
              ? "完整英文句子里有空格。先找到让空格稳定出现的分组边界，再检查每个字节的读法。"
              : "每次只挪一格，观察乱码里是否开始出现认识的词。"}
          </p>
        </Show>
      </div>

      <MobileStickyPreview
        class="decoding-mobile-output"
        defaultExpanded={manualPixels() !== null}
        label="OUTPUT / E-01"
        summary={outputSummary()}
      >
        <section aria-label="实时解码输出" class="decoding-instrument__screen">
          <div class="decoding-instrument__screen-top">
            <span>OUTPUT / E-01</span>
            <Show when={stage()?.index === 3 && targetDiff() !== null}>
              <span class={targetDiff() === 0 ? "is-aligned" : ""}>
                {targetDiff() === 0 ? "SIGNAL LOCKED" : `${targetDiff()} px misaligned`}
              </span>
            </Show>
            <Show when={stage()?.index === 5}>
              <span>
                {controls().channel.toUpperCase()} · BIT {controls().bitPlane}
              </span>
            </Show>
          </div>

          <Show when={stage()?.index === 1 || stage()?.index === 2}>
            <div class="decoding-instrument__text-result" aria-live="polite">
              <code>
                {output()?.lastRun && "text" in output()!.lastRun!
                  ? (output()!.lastRun as { text: string }).text
                  : "等待读取…"}
              </code>
            </div>
            <div class="decoding-instrument__screen-foot">
              <span>ASCII</span>
              <span>
                {stage()?.index === 2
                  ? `${controls().groupSize}-BIT · ${controls().bitOrder.toUpperCase()}`
                  : `SHIFT ${controls().shift}`}
              </span>
            </div>
          </Show>

          <Show when={stage()?.index === 3 && manualPixels()}>
            {(pixels) => (
              <div class="decoding-instrument__pixel-output">
                <PixelCanvas
                  ariaLabel="BMP 实时解码图像（点击像素联动字节）"
                  diffAgainst={output()?.targetPixels ?? undefined}
                  grid={false}
                  onPixelClick={(index) => props.onFocus?.(pixelFocus(index, "BMP 像素"))}
                  pixelSize={Math.max(
                    3,
                    Math.floor(256 / Math.max(pixels().length, pixels()[0]?.length ?? 1)),
                  )}
                  pixels={pixels()}
                  selectedPixel={selectedPixelIndex()}
                />
                <p>{bmpFeedback()}</p>
                <Show when={selectedPixelReadout()}>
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

          <Show when={stage()?.index === 4 && currentFile()}>
            <div class="decoding-instrument__file-output">
              <p class="decoding-instrument__file-label">
                {currentFile()?.id}{" "}
                <span>
                  ·{" "}
                  {currentVerified()
                    ? `${labelOf(currentVerified()!)} 槽`
                    : currentPrediction()
                      ? `${labelOf(currentPrediction()!)} · 待通电`
                      : "尚未贴标签"}
                </span>
              </p>
              <Show
                when={decodedProduct()}
                fallback={
                  <div class="decoding-instrument__file-empty">
                    <strong>阶段一：先凭字节指纹判断</strong>
                    <p>
                      上方字节流只展示元信息、前 64
                      字节和三种探针。贴好标签后按「通电验证」，才会真正接上解码器。
                    </p>
                  </div>
                }
              >
                {(readout) => (
                  <>
                    <p
                      class={`decoding-instrument__verdict ${
                        currentVerifiedCorrect() ? "is-correct" : "is-wrong"
                      }`}
                      role="status"
                    >
                      <strong>{currentVerifiedCorrect() ? "判断正确" : "判断错误"}</strong>
                      <span>
                        {currentVerifiedCorrect()
                          ? `这就是 ${labelOf(readout().decoder)} 读出来的产物。`
                          : `这不是失败提示：下面真的是 ${labelOf(readout().decoder)} 解码器跑出的结果。`}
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
                    <Show when={readout().decoder === "audio" && currentFile()}>
                      <AudioScope bytes={currentFile()!.bytes} />
                      <div class="decoding-instrument__audio-controls">
                        <button
                          class="decoding-instrument__action"
                          disabled={isPlaying()}
                          onClick={playCurrentFile}
                          type="button"
                        >
                          {isPlaying() ? "播放中…" : "▶ 播放声音"}
                        </button>
                        <button
                          class="decoding-instrument__quiet"
                          disabled={!isPlaying()}
                          onClick={stopPlayback}
                          type="button"
                        >
                          停止
                        </button>
                        <button
                          aria-pressed={muted() ? "true" : "false"}
                          class="decoding-instrument__quiet"
                          onClick={() => {
                            const nextMuted = !muted();
                            setMuted(nextMuted);
                            if (audioGain) audioGain.gain.value = nextMuted ? 0 : 0.55;
                          }}
                          type="button"
                        >
                          {muted() ? "已静音" : "静音"}
                        </button>
                      </div>
                      <Show when={!currentVerifiedCorrect()}>
                        <p class="decoding-instrument__wrong-hint">
                          把这段字节硬当声音，听到的就是噪声；波形和长度却在提醒你真正的格式。
                        </p>
                      </Show>
                      <Show when={audioError()}>
                        {(error) => (
                          <p class="decoding-instrument__audio-error" role="alert">
                            {error()}
                          </p>
                        )}
                      </Show>
                    </Show>
                    <Show when={!currentVerifiedCorrect()}>
                      <p class="decoding-instrument__wrong-hint" aria-live="polite">
                        {currentFile()
                          ? wrongDecoderHint(currentFile()!.bytes, readout().decoder)
                          : ""}
                      </p>
                      <p class="decoding-instrument__retry-copy">
                        改一个标签再按「通电验证」，不用重看整张表。
                      </p>
                    </Show>
                    <Show when={currentVerifiedCorrect()}>
                      <div class="decoding-instrument__adopt-row">
                        <button
                          class="decoding-instrument__action"
                          onClick={() => {
                            const file = currentFile();
                            const artifact = file
                              ? decodeFile(file.bytes, readout().decoder)
                              : null;
                            if (artifact) props.actions.setVerdict(fileIndex(), artifact);
                          }}
                          type="button"
                        >
                          {fileAdopted() ? "已采用此读法 ✓" : "采用这个读法"}
                        </button>
                        <Show when={fileAdopted()}>
                          <span>证据已钉入，换下一份文件</span>
                        </Show>
                      </div>
                    </Show>
                  </>
                )}
              </Show>
            </div>
          </Show>

          <Show when={stage()?.index === 5 && manualPixels()}>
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
                  selectedPixel={selectedPixelIndex()}
                />
                <p>{xrayFeedback()}</p>
                <Show when={selectedPixelReadout()}>
                  {(pixel) => (
                    <p class="decoding-instrument__pixel-readout" aria-live="polite">
                      已透视像素 #{pixel().index} · ({pixel().x}, {pixel().y}) · 当前{" "}
                      {controls().channel.toUpperCase()} 通道的 LSB 正在顶部拼字节
                    </p>
                  )}
                </Show>
                <Show
                  when={(() => {
                    const result = output()?.lastRun;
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
              const current = payload();
              return stage()?.index === 6 && current?.kind === "repair" ? current : null;
            })()}
          >
            {(currentPayload) => (
              <div class="decoding-instrument__repair-grid">
                <For each={repairFrames()}>
                  {(pixels, index) => {
                    const sample = () => currentPayload().samples[index()];
                    const focused = () => props.focus?.sampleIndex === index();
                    const repaired = () => {
                      const result = output()?.lastRun;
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
                            {repaired() ? "猫已修复 ✓" : faultCopy[faultId()]}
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

          <Show when={stage()?.index !== 6 && output()?.runError}>
            {(error) => (
              <p class="decoding-instrument__error" role="alert">
                代码没有跑通：{error()}
              </p>
            )}
          </Show>
        </section>
      </MobileStickyPreview>
    </section>
  );
}
