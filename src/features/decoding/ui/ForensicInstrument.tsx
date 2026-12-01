import { createEffect, createMemo, createSignal } from "solid-js";
import type { DecodingLabActions, DecodingLabViewModel } from "../controller/viewModel.ts";
import { decodeBmp, pixelDiffCount, type PixelMatrix } from "../domain/bmp.ts";
import { hiddenTextAtChannel } from "../domain/byteMicroscope.ts";
import { classifyFileBytes, labelOf } from "../domain/fileFingerprint.ts";
import { decodeFile, repairFaultPixels } from "../domain/forensics.ts";
import type { DecoderChoice, DecodingControls } from "../domain/protocol.ts";
import type { DecodingFocus } from "./decodingFocus.ts";
import { ForensicControls } from "./ForensicControls.tsx";
import { ForensicOutput } from "./ForensicOutput.tsx";
import { useForensicAudio } from "./useForensicAudio.ts";
import "./decoding-controls.css";

type Props = {
  model: DecodingLabViewModel;
  actions: DecodingLabActions;
  focus?: DecodingFocus;
  onFocus?: (focus: DecodingFocus) => void;
};

const CHANNEL_INDEX = { r: 0, g: 1, b: 2 } as const;

export function ForensicInstrument(props: Props) {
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

  const set = (patch: Partial<DecodingControls>) => props.actions.setControls(patch);
  const files = createMemo(() => {
    const value = payload();
    return value?.kind === "files" ? value.files : [];
  });
  const currentFile = createMemo(() => files()[fileIndex()]);
  const currentPrediction = createMemo(() => predictions()[fileIndex()] ?? null);
  const currentVerified = createMemo(() => verifiedDecoders()[fileIndex()] ?? null);
  const currentTruth = createMemo(() => {
    const file = currentFile();
    return file ? classifyFileBytes(file.bytes) : null;
  });
  const currentVerifiedCorrect = createMemo(
    () => currentVerified() !== null && currentVerified() === currentTruth(),
  );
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

  createEffect(
    () => props.focus?.sampleIndex,
    (sampleIndex) => {
      if (stage()?.index === 4 && sampleIndex !== undefined && sampleIndex !== fileIndex()) {
        setFileIndex(sampleIndex);
      }
    },
  );

  const playbackKey = createMemo(
    () =>
      `${stage()?.index ?? ""}:${fileIndex()}:${currentVerified() ?? ""}:${
        currentPrediction() ?? ""
      }`,
  );
  const audio = useForensicAudio({
    bytes: () => currentFile()?.bytes ?? null,
    enabled: () => currentVerified() === "audio",
    playbackKey,
  });

  const updatePrediction = (decoder: DecoderChoice) => {
    const index = fileIndex();
    if (currentPrediction() === decoder) return;
    const invalidatesAdoptedVerdict =
      Boolean(props.model.verdicts[index]) || currentVerifiedCorrect();
    setPredictions((previous) => previous.map((value, at) => (at === index ? decoder : value)));
    setVerifiedDecoders((previous) => previous.map((value, at) => (at === index ? null : value)));
    setVerifyNotice(null);
    if (invalidatesAdoptedVerdict) props.actions.setVerdict(index, null);
  };

  const verifyCurrentFile = () => {
    const file = currentFile();
    const decoder = currentPrediction();
    if (!file) return;
    if (!decoder) {
      setVerifyNotice("先给这个文件贴一个标签，再验证读取。");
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

  const bmpMatrix = createMemo(() => {
    const currentPayload = payload();
    return currentPayload?.kind === "bmp" ? decodeBmp(currentPayload.bytes) : null;
  });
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
    if (controls().width === 16) return "像素还是连成片。每行到底该装多少个像素？";
    if (!controls().bottomUp) return "轮廓出现了，但这只猫在倒立。";
    if (controls().channels === "rgb") return "形状和方向对了，颜色却像换了一只猫。";
    return "还差一点；让起点、宽度、方向与颜色同时服从文件头。";
  });
  const hiddenSignal = createMemo(() => {
    if (stage()?.index !== 5 || controls().bitPlane !== 0) return null;
    const pixels = bmpMatrix();
    return pixels ? hiddenTextAtChannel(pixels, CHANNEL_INDEX[controls().channel]) : null;
  });
  const selectedPixelIndex = createMemo(() => {
    const current = props.focus;
    if (!current) return null;
    return current.kind === "pixel" ? current.pixelIndex : (current.pixelIndex ?? null);
  });
  const selectedPixelReadout = createMemo(() => {
    const index = selectedPixelIndex();
    const matrix = bmpMatrix();
    if (index === null || !matrix) return null;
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
    return currentPayload.samples.map((sample) => repairFaultPixels(sample.bytes, sample.id));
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
            ? `${labelOf(currentPrediction()!)} · 待验证`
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
  const adoptReadout = (decoder: DecoderChoice) => {
    const file = currentFile();
    if (!file) return;
    props.actions.setVerdict(fileIndex(), decodeFile(file.bytes, decoder));
  };

  return (
    <section aria-label="取证操作台" class="decoding-instrument">
      <ForensicControls
        controls={controls()}
        currentFile={currentFile()}
        currentPrediction={currentPrediction()}
        currentVerified={currentVerified()}
        currentVerifiedCorrect={currentVerifiedCorrect()}
        fileIndex={fileIndex()}
        files={files()}
        hiddenSignal={hiddenSignal()}
        onFocus={props.onFocus}
        onSelectFile={setFileIndex}
        onSelectPrediction={updatePrediction}
        onSetControls={set}
        onVerify={verifyCurrentFile}
        output={output()}
        stage={stage()}
        stageClue={stageClue()}
        verdicts={props.model.verdicts}
        verifyNotice={verifyNotice()}
      />
      <ForensicOutput
        audioError={audio.audioError()}
        bmpFeedback={bmpFeedback()}
        controls={controls()}
        currentFile={currentFile()}
        currentPrediction={currentPrediction()}
        currentVerified={currentVerified()}
        currentVerifiedCorrect={currentVerifiedCorrect()}
        decodedProduct={decodedProduct()}
        fileAdopted={fileAdopted()}
        focus={props.focus}
        isPlaying={audio.isPlaying()}
        manualPixels={manualPixels()}
        muted={audio.muted()}
        onAdopt={adoptReadout}
        onFocus={props.onFocus}
        onPlay={audio.play}
        onStop={audio.stopPlayback}
        onToggleMute={audio.toggleMuted}
        output={output()}
        outputSummary={outputSummary()}
        payload={payload()}
        repairFrames={repairFrames()}
        selectedPixelIndex={selectedPixelIndex()}
        selectedPixelReadout={selectedPixelReadout()}
        stage={stage()}
        targetDiff={targetDiff()}
        xrayFeedback={xrayFeedback()}
      />
    </section>
  );
}
