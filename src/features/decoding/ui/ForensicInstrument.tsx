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
import type { DecoderChoice, DecodingControls } from "../domain/protocol.ts";
import type { DecodingLabActions, DecodingLabViewModel } from "../controller/viewModel.ts";
import { PixelCanvas } from "./PixelCanvas.tsx";
import "./decoding-controls.css";

type Props = { model: DecodingLabViewModel; actions: DecodingLabActions };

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

function FillNumber(props: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  suffix: string;
  hint?: string;
  onChange: (value: number) => void;
}) {
  const commit = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    props.onChange(Math.min(props.max, Math.max(props.min, parsed)));
  };
  return (
    <label class="decoding-fill-number" for={props.id}>
      <span class="decoding-fill-number__label">{props.label}</span>
      <span class="decoding-fill-number__field">
        <input
          aria-label={props.label}
          id={props.id}
          inputmode="numeric"
          max={props.max}
          min={props.min}
          onFocus={(event) => event.currentTarget.select()}
          onInput={(event) => commit(event.currentTarget.value)}
          step="1"
          type="number"
          value={props.value}
        />
        <span>{props.suffix}</span>
      </span>
      <Show when={props.hint}>
        <small>{props.hint}</small>
      </Show>
    </label>
  );
}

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
  const [fileChoices, setFileChoices] = createSignal<(DecoderChoice | null)[]>(
    props.model.verdicts.map((verdict) => verdict?.decoder ?? null),
  );
  const [isPlaying, setIsPlaying] = createSignal(false);
  const [muted, setMuted] = createSignal(false);
  const [audioError, setAudioError] = createSignal<string | null>(null);

  let audioContext: AudioContext | undefined;
  let audioSource: AudioBufferSourceNode | undefined;
  let audioGain: GainNode | undefined;

  createEffect(
    () => props.model.verdicts,
    (verdicts) => {
      setFileChoices(verdicts.map((verdict) => verdict?.decoder ?? null));
    },
  );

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
    if (!file || fileChoices()[fileIndex()] !== "audio") return;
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

  // Solid 2 effects rerun on any upstream invalidation; memo equality keeps
  // draft saves and adoption updates from interrupting the same sample.
  const playbackKey = createMemo(
    () => `${stage()?.index ?? ""}:${fileIndex()}:${fileChoices()[fileIndex()] ?? ""}`,
  );
  createEffect(playbackKey, () => stopPlayback());
  onCleanup(stopPlayback);

  const set = (patch: Partial<DecodingControls>) => props.actions.setControls(patch);
  const files = createMemo(() => {
    const value = payload();
    return value?.kind === "files" ? value.files : [];
  });
  const currentFile = createMemo(() => files()[fileIndex()]);
  const selectedChoice = createMemo(() => fileChoices()[fileIndex()] ?? null);
  const fileReadout = createMemo(() => {
    const file = currentFile();
    const choice = selectedChoice();
    return file && choice ? decodeFile(file.bytes, choice) : null;
  });
  const chooseFileDecoder = (index: number, choice: DecoderChoice) => {
    const file = files()[index];
    if (!file) return;
    setFileChoices((previous) => {
      const next = [...previous];
      next[index] = choice;
      return next;
    });
    setFileIndex(index);
    props.actions.setVerdict(index, decodeFile(file.bytes, choice));
  };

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
            <label class="decoding-instrument__dial" for={`${controlId}-shift`}>
              <span>
                <span>字符偏移</span>
                <strong>
                  {controls().shift > 0 ? "+" : ""}
                  {controls().shift}
                </strong>
              </span>
              <input
                aria-label="字符偏移"
                id={`${controlId}-shift`}
                max="26"
                min="-26"
                onInput={(event) => set({ shift: Number(event.currentTarget.value) })}
                type="range"
                value={controls().shift}
              />
              <small>ASCII 字符表 · A–Z</small>
            </label>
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
            <label class="decoding-instrument__dial" for={`${controlId}-bit-offset`}>
              <span>
                <span>起始偏移</span>
                <strong>{controls().bitOffset} bit</strong>
              </span>
              <input
                aria-label="起始位偏移"
                id={`${controlId}-bit-offset`}
                max="7"
                min="0"
                onInput={(event) => set({ bitOffset: Number(event.currentTarget.value) })}
                type="range"
                value={controls().bitOffset}
              />
            </label>
          </div>
        </Show>

        <Show when={stage()?.index === 3}>
          <div class="decoding-instrument__group">
            <p class="decoding-instrument__eyebrow">BMP 显影 / LIVE DECODE</p>
            <h2>让雪花对齐成猫</h2>
            <label class="decoding-instrument__dial" for={`${controlId}-width`}>
              <span>
                <span>Width · 每行像素</span>
                <strong>{controls().width} px</strong>
              </span>
              <input
                aria-label="Width"
                id={`${controlId}-width`}
                max="32"
                min="1"
                onInput={(event) => set({ width: Number(event.currentTarget.value) })}
                type="range"
                value={controls().width}
              />
            </label>
            <label class="decoding-instrument__dial" for={`${controlId}-offset`}>
              <span>
                <span>Offset · 数据起点</span>
                <strong>{controls().offset} byte</strong>
              </span>
              <input
                aria-label="Offset"
                id={`${controlId}-offset`}
                max="96"
                min="0"
                onInput={(event) => set({ offset: Number(event.currentTarget.value) })}
                type="range"
                value={controls().offset}
              />
            </label>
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
            <h2>把三份文件的读法填完</h2>
            <p class="decoding-instrument__worksheet-cue">
              每份文件先观察字节，再点一枚读法芯片。填对一份，右边就出现它真正的产物。
            </p>
            <div aria-label="文件读法工作纸" class="decoding-file-sheet">
              <For each={files()}>
                {(file, index) => (
                  <article
                    class={`decoding-file-sheet__row${
                      fileIndex() === index() ? " is-selected" : ""
                    }`}
                  >
                    <button
                      aria-label={`查看文件 ${file.id}`}
                      aria-pressed={fileIndex() === index() ? "true" : "false"}
                      class="decoding-file-sheet__file"
                      onClick={() => setFileIndex(index())}
                      type="button"
                    >
                      <span>
                        {String(index() + 1).padStart(2, "0")} · {file.id}
                      </span>
                      <small>{file.meta}</small>
                    </button>
                    <div aria-label={`${file.id} 的读法填空`} class="decoding-file-sheet__choices">
                      <For each={DECODERS}>
                        {(item) => (
                          <button
                            aria-label={`${file.id} 读作 ${item.mark} ${item.title}`}
                            aria-pressed={fileChoices()[index()] === item.id ? "true" : "false"}
                            onClick={() => chooseFileDecoder(index(), item.id)}
                            type="button"
                          >
                            <small>{item.mark}</small>
                            {item.title}
                          </button>
                        )}
                      </For>
                    </div>
                  </article>
                )}
              </For>
            </div>
            <p class="decoding-instrument__worksheet-status" aria-live="polite">
              {fileChoices().filter(Boolean).length} / {files().length} 份读法已填
            </p>
          </div>
        </Show>

        <Show when={stage()?.index === 5}>
          <div class="decoding-instrument__group">
            <p class="decoding-instrument__eyebrow">X-RAY / BIT PLANE</p>
            <h2>补齐 X 光参数</h2>
            <FillNumber
              hint="最低位是 Bit 0；先把 X 光逐层往下调。"
              id={`${controlId}-plane`}
              label="位平面"
              max={7}
              min={0}
              onChange={(bitPlane) => set({ bitPlane })}
              suffix="bit"
              value={controls().bitPlane}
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
            <Show when={hiddenSignal()}>
              <p class="decoding-instrument__clue">
                隐藏字形浮出来了。把刚才看到的通道填进右侧代码，一次读完整段密文。
              </p>
              <button
                class="decoding-instrument__link"
                onClick={() => set({ extraction: true })}
                type="button"
              >
                用代码提取 →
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
                ariaLabel="BMP 实时解码图像"
                diffAgainst={output()?.targetPixels ?? undefined}
                grid={false}
                pixelSize={Math.max(
                  3,
                  Math.floor(256 / Math.max(pixels().length, pixels()[0]?.length ?? 1)),
                )}
                pixels={pixels()}
              />
              <p>{bmpFeedback()}</p>
            </div>
          )}
        </Show>

        <Show when={stage()?.index === 4 && currentFile()}>
          <div class="decoding-instrument__file-output">
            <p class="decoding-instrument__file-label">
              {currentFile()?.id}{" "}
              <span>
                ·{" "}
                {selectedChoice()
                  ? `${DECODERS.find((item) => item.id === selectedChoice())?.title}读法`
                  : "等待填写读法"}
              </span>
            </p>
            <Show
              fallback={
                <p class="decoding-instrument__file-empty">
                  在左边的读法填空里点一枚芯片，看看这串字节会变成什么。
                </p>
              }
              when={fileReadout()}
            >
              {(readout) => (
                <>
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
                    <Show when={audioError()}>
                      {(error) => (
                        <p class="decoding-instrument__audio-error" role="alert">
                          {error()}
                        </p>
                      )}
                    </Show>
                  </Show>
                  <p class="decoding-instrument__worksheet-status">读法已填入 · 继续看下一份文件</p>
                </>
              )}
            </Show>
          </div>
        </Show>

        <Show when={stage()?.index === 5 && manualPixels()}>
          {(pixels) => (
            <div class="decoding-instrument__pixel-output decoding-instrument__pixel-output--xray">
              <PixelCanvas
                ariaLabel="猫图位平面 X 光"
                grid={false}
                pixelSize={Math.max(
                  3,
                  Math.floor(288 / Math.max(pixels().length, pixels()[0]?.length ?? 1)),
                )}
                pixels={pixels()}
              />
              <p>{xrayFeedback()}</p>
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
                  return (
                    <figure class={repaired() ? "is-repaired" : ""}>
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
                        <small>{repaired() ? "文件头规则已对上" : "看文件头，不要猜像素"}</small>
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
    </section>
  );
}
