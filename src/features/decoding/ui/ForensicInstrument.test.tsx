import { fireEvent, render, screen, within } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import type { DecodingLabActions, DecodingLabViewModel } from "../controller/viewModel.ts";
import { decodeBmp, encodeBmp, type PixelMatrix } from "../domain/bmp.ts";
import { AUDIO_SAMPLE_RATE, defaultControls, melodyBytes } from "../domain/forensics.ts";
import { pixelFocus } from "./decodingFocus.ts";
import { ForensicInstrument } from "./ForensicInstrument.tsx";

const TEXT = "Hello World";
const TEXT_BYTES = [...TEXT].map((char) => char.charCodeAt(0));
const IMAGE_PIXELS: PixelMatrix = Array.from({ length: 8 }, (_, y) =>
  Array.from({ length: 8 }, (_, x) => [(x * 31 + y * 7) % 256, (y * 37) % 256, (x + y) % 256]),
);
const IMAGE_BYTES = IMAGE_PIXELS.flatMap((row) => row.flat());
const AUDIO_BYTES = melodyBytes([220]);

function stageModel(index = 4): DecodingLabViewModel {
  return {
    stage: {
      index,
      id: `stage-${index}`,
      title: "证据盘",
      englishTitle: "Evidence",
      track: "core",
      kind: index === 4 ? "files" : "bmp-script",
      mission: "读出证据",
      task: "采用读法",
      judgeNote: "比对产物",
      takeaway: "字节有不同读法",
      starterCode: "",
    },
    stagePassed: false,
    finalMessage: null,
    controls: defaultControls(index),
    evidence: [],
    rail: { corePassed: 3, coreTotal: 6, core: [], challenges: [] },
    feedback: {
      saveStatus: "idle",
      unresolvedSyncConflict: false,
      conflictLocalAvailable: false,
      message: null,
      error: null,
    },
    payload: {
      kind: "files",
      files: [
        { id: "E-01-A", meta: "短采样 · 18 字节", bytes: TEXT_BYTES },
        { id: "E-01-B", meta: "中采样 · 192 字节", bytes: IMAGE_BYTES },
        { id: "E-01-C", meta: "长采样 · 8,000 字节", bytes: AUDIO_BYTES },
      ],
    },
    verdicts: [],
    editor: null,
    output: null,
    submission: { submitting: false, blocker: null },
    judge: null,
  };
}

function selectPrediction(decoder: "文字" | "图像" | "声音") {
  const group = screen.getByRole("group", { name: /预测标签/ });
  fireEvent.click(within(group).getByRole("button", { name: new RegExp(decoder) }));
  flush();
}

function verifyCurrentFile() {
  fireEvent.click(screen.getByRole("button", { name: "验证读取 / 接入解码器" }));
  flush();
}

async function startVerifiedAudio() {
  fireEvent.click(screen.getByRole("button", { name: /E-01-C/ }));
  flush();
  selectPrediction("声音");
  verifyCurrentFile();
  fireEvent.click(screen.getByRole("button", { name: /播放声音/ }));
  await Promise.resolve();
}

function actions(): DecodingLabActions {
  return {
    selectStage: vi.fn(),
    dismissMessage: vi.fn(),
    setCode: vi.fn(),
    setControls: vi.fn(),
    run: vi.fn(),
    setVerdict: vi.fn(),
    submit: vi.fn(async () => undefined),
    restoreConflictLocal: vi.fn(),
    discardConflictLocal: vi.fn(),
    retrySyncConflict: vi.fn(),
  };
}

function audioMock(options: { deferResume?: boolean } = {}) {
  let resumePlayback: (() => void) | undefined;
  const source = { connect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null };
  const gain = { gain: { value: 1 }, connect: vi.fn() };
  const copyToChannel = vi.fn();
  const createBuffer = vi.fn(() => ({ copyToChannel }));
  const createGain = vi.fn(() => gain);
  const close = vi.fn(async () => undefined);
  const resume = vi.fn(() =>
    options.deferResume
      ? new Promise<void>((resolve) => {
          resumePlayback = resolve;
        })
      : Promise.resolve(),
  );
  const constructor = vi.fn(function () {
    return {
      state: "running",
      destination: {},
      createBuffer,
      createBufferSource: vi.fn(() => source),
      createGain,
      close,
      resume,
    };
  });
  vi.stubGlobal("AudioContext", constructor);
  return {
    constructor,
    source,
    gain,
    createBuffer,
    createGain,
    copyToChannel,
    close,
    resume,
    resumePlayback: () => resumePlayback?.(),
  };
}

afterEach(() => vi.unstubAllGlobals());

it("keeps the detective clue in view instead of hiding it behind the hint toggle", () => {
  const model = stageModel(1);
  render(() => (
    <ForensicInstrument
      actions={actions()}
      model={{
        ...model,
        stage: { ...model.stage!, clue: "截获记录：这段暗号以 LAB 开头。" },
      }}
    />
  ));
  expect(screen.getByLabelText("侦探线索")).toHaveTextContent("以 LAB 开头");
  expect(screen.getByRole("slider", { name: "字符偏移" })).toBeInTheDocument();
});

it("offers all four bit widths and the hidden-bit alignment controls", () => {
  const act = actions();
  render(() => <ForensicInstrument actions={act} model={stageModel(2)} />);
  expect(screen.getByRole("button", { name: "5-bit" })).toBeVisible();
  expect(screen.getByRole("button", { name: "6-bit" })).toBeVisible();
  expect(screen.getByRole("button", { name: "7-bit" })).toBeVisible();
  expect(screen.getByRole("button", { name: "8-bit" })).toBeVisible();
  expect(screen.getByRole("slider", { name: "起始位偏移" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "6-bit" }));
  expect(act.setControls).toHaveBeenCalledWith({ groupSize: 6 });
});

it("renders the BMP repair feedback only once beneath the live image", () => {
  const model = stageModel(3);
  const pixels: PixelMatrix = [
    [
      [255, 128, 0],
      [0, 128, 255],
    ],
  ];
  render(() => (
    <ForensicInstrument
      actions={actions()}
      model={{
        ...model,
        stage: { ...model.stage!, kind: "bmp" },
        payload: { kind: "bmp", bytes: [0, 0, 0, 0], width: 2, height: 1 },
        output: {
          runError: null,
          lastRun: { pixels },
          stdout: null,
          repairDiagnostics: [],
          planePixels: null,
          targetPixels: pixels,
          pixelDiff: 0,
        },
      }}
    />
  ));
  expect(screen.getAllByText("猫回来了。你修好的是读法，一个字节没改。")).toHaveLength(1);
});

it("keeps the original Width and Offset slider names while showing the longer labels", () => {
  render(() => <ForensicInstrument actions={actions()} model={stageModel(3)} />);
  expect(screen.getByRole("slider", { name: "Width" })).toBeInTheDocument();
  expect(screen.getByRole("slider", { name: "Offset" })).toBeInTheDocument();
  expect(screen.getByText("· 每行像素")).toBeVisible();
  expect(screen.getByText("· 数据起点")).toBeVisible();
});

it("requires a click, caps samples, and stops audio when the decoder slot changes", async () => {
  const audio = audioMock();
  render(() => <ForensicInstrument actions={actions()} model={stageModel()} />);
  fireEvent.click(screen.getByRole("button", { name: /E-01-C/ }));
  flush();
  selectPrediction("声音");
  expect(audio.constructor).not.toHaveBeenCalled();
  verifyCurrentFile();
  expect(audio.constructor).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /播放声音/ }));
  await Promise.resolve();
  expect(audio.constructor).toHaveBeenCalledWith();
  expect(audio.createBuffer).toHaveBeenCalledWith(1, AUDIO_BYTES.length, AUDIO_SAMPLE_RATE);
  expect(audio.source.start).toHaveBeenCalledOnce();
  expect(audio.gain.gain.value).toBe(0.55);
  const samples = audio.copyToChannel.mock.calls[0][0] as Float32Array;
  expect(Math.max(...samples.map(Math.abs)) * audio.gain.gain.value).toBeLessThanOrEqual(0.14);
  fireEvent.click(screen.getByRole("button", { name: "静音" }));
  expect(audio.gain.gain.value).toBe(0);
  selectPrediction("图像");
  flush();
  expect(audio.source.stop).toHaveBeenCalledOnce();
  expect(audio.close).toHaveBeenCalledOnce();
});

it("labels a file before powering its decoder and keeps a wrong product inspectable", () => {
  const act = actions();
  render(() => <ForensicInstrument actions={act} model={stageModel()} />);
  expect(screen.queryByRole("button", { name: /播放声音/ })).toBeNull();
  selectPrediction("图像");
  verifyCurrentFile();

  expect(screen.getByText("判断错误")).toBeVisible();
  expect(screen.getByText(/按图像读出来只有噪点/)).toBeVisible();
  expect(screen.getByRole("img", { name: "图像槽解码结果" })).toBeVisible();
  expect(act.setVerdict).not.toHaveBeenCalled();

  selectPrediction("文字");
  expect(screen.queryByText("判断错误")).toBeNull();
  verifyCurrentFile();
  expect(screen.getByText("判断正确")).toBeVisible();
  expect(screen.getByText(TEXT)).toBeVisible();
  expect(act.setVerdict).toHaveBeenCalledWith(0, { decoder: "text", text: TEXT });

  selectPrediction("声音");
  expect(act.setVerdict).toHaveBeenLastCalledWith(0, null);
});

it("invites a label instead of guessing when power is pressed first", () => {
  render(() => <ForensicInstrument actions={actions()} model={stageModel()} />);
  verifyCurrentFile();
  expect(screen.getByRole("alert")).toHaveTextContent("先给这个文件贴一个标签");
});

it("restores adopted verdict labels from saved progress", () => {
  const model = stageModel();
  render(() => (
    <ForensicInstrument
      actions={actions()}
      model={{
        ...model,
        verdicts: [{ decoder: "text", text: TEXT }],
      }}
    />
  ));
  flush();
  expect(screen.getByRole("button", { name: /TXT.*文字/ })).toHaveAttribute("aria-pressed", "true");
  expect(
    within(screen.getByRole("button", { name: /E-01-A/ })).getByLabelText("已采用"),
  ).toBeVisible();
});

it("keeps the label panel on the file selected by the byte probe", () => {
  const focusSpy = vi.fn();
  render(() => (
    <ForensicInstrument
      actions={actions()}
      focus={{ kind: "range", start: 0, end: 128, sampleIndex: 1 }}
      model={stageModel()}
      onFocus={focusSpy}
    />
  ));
  flush();
  expect(screen.getByRole("button", { name: /E-01-B/ })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: /E-01-C/ }));
  expect(focusSpy).toHaveBeenCalledWith(
    expect.objectContaining({ sampleIndex: 2, label: "E-01-C" }),
  );
});

it("uses the byte focus to highlight a stage-three canvas pixel", () => {
  const model = stageModel(3);
  const pixels: PixelMatrix = [
    [
      [255, 128, 0],
      [0, 128, 255],
    ],
  ];
  const bytes = encodeBmp(pixels);
  const focusSpy = vi.fn();
  render(() => (
    <ForensicInstrument
      actions={actions()}
      focus={pixelFocus(0, "BMP 像素")}
      model={{
        ...model,
        stage: { ...model.stage!, kind: "bmp" },
        payload: { kind: "bmp", bytes, width: 2, height: 1 },
        output: {
          runError: null,
          lastRun: { pixels },
          stdout: null,
          repairDiagnostics: [],
          planePixels: null,
          targetPixels: pixels,
          pixelDiff: 0,
        },
      }}
      onFocus={focusSpy}
    />
  ));
  expect(screen.getByText(/PIXEL #0/)).toBeVisible();
  const canvas = screen.getByRole("img", { name: /BMP 实时解码图像/ });
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
    bottom: 10,
    height: 10,
    left: 0,
    right: 20,
    top: 0,
    width: 20,
    x: 0,
    y: 0,
    toJSON: () => undefined,
  });
  fireEvent.click(canvas, { clientX: 15, clientY: 5 });
  expect(focusSpy).toHaveBeenCalledWith(expect.objectContaining({ kind: "pixel", pixelIndex: 1 }));
  fireEvent.keyDown(canvas, { key: "ArrowLeft" });
  expect(focusSpy).toHaveBeenLastCalledWith(
    expect.objectContaining({ kind: "pixel", pixelIndex: 0 }),
  );
  fireEvent.keyDown(canvas, { key: "Enter" });
  expect(focusSpy).toHaveBeenLastCalledWith(
    expect.objectContaining({ kind: "pixel", pixelIndex: 0 }),
  );
});

it("shows the live output in a single mobile preview without adding a second live region", () => {
  const model = stageModel(1);
  const view = render(() => (
    <ForensicInstrument
      actions={actions()}
      model={{
        ...model,
        output: {
          runError: null,
          lastRun: { text: "HELLO" },
          stdout: null,
          repairDiagnostics: [],
          planePixels: null,
          targetPixels: null,
          pixelDiff: null,
        },
      }}
    />
  ));
  const preview = view.container.querySelector(".decoding-mobile-output");
  if (!preview) throw new Error("missing mobile output preview");
  expect(preview.querySelector(".mobile-sticky-preview-head")).toHaveTextContent("OUTPUT / E-01");
  expect(preview.querySelector(".mobile-sticky-preview-summary")).toHaveTextContent("HELLO");
  expect(preview.querySelectorAll('[aria-live="polite"]')).toHaveLength(1);
});

it("offers a one-click eight-pixel X-ray probe on stage five", () => {
  const model = stageModel(5);
  const pixels = IMAGE_PIXELS;
  const bytes = encodeBmp(pixels);
  const focusSpy = vi.fn();
  render(() => (
    <ForensicInstrument
      actions={actions()}
      focus={null}
      model={{
        ...model,
        payload: { kind: "bmp", bytes, width: 8, height: 8 },
        output: {
          runError: null,
          lastRun: null,
          stdout: null,
          repairDiagnostics: [],
          planePixels: decodeBmp(bytes),
          targetPixels: decodeBmp(bytes),
          pixelDiff: 0,
        },
      }}
      onFocus={focusSpy}
    />
  ));
  fireEvent.click(screen.getByRole("button", { name: "透视前 8 个像素 →" }));
  expect(focusSpy).toHaveBeenCalledWith(expect.objectContaining({ kind: "pixel", pixelIndex: 0 }));
});

it("highlights the repair card named by a byte-header focus", () => {
  const model = stageModel(6);
  const pixels = IMAGE_PIXELS;
  const samples = (["offset", "channels", "height"] as const).map((id) => ({
    id,
    bytes: encodeBmp(pixels, id === "height" ? { topDown: true } : {}),
    width: 8,
    height: id === "height" ? -8 : 8,
    offset: 54,
  }));
  render(() => (
    <ForensicInstrument
      actions={actions()}
      focus={{ kind: "range", start: 10, end: 14, sampleIndex: 1 }}
      model={{
        ...model,
        stage: { ...model.stage!, kind: "repair" },
        payload: { kind: "repair", samples },
      }}
    />
  ));
  expect(screen.getByRole("figure", { name: "颜色通道读反 · 蓝精灵猫预览" })).toHaveAttribute(
    "aria-current",
    "true",
  );
});

it("stops audio when the evidence file changes", async () => {
  const audio = audioMock();
  render(() => <ForensicInstrument actions={actions()} model={stageModel()} />);
  await startVerifiedAudio();
  expect(audio.source.start).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: /E-01-A/ }));
  flush();
  expect(audio.source.stop).toHaveBeenCalledOnce();
  expect(audio.close).toHaveBeenCalledOnce();
});

it("shows a recoverable error when the device rejects AudioContext construction", async () => {
  const audio = audioMock();
  audio.constructor.mockImplementationOnce(function () {
    throw new DOMException("Unsupported output device", "NotSupportedError");
  });
  render(() => <ForensicInstrument actions={actions()} model={stageModel()} />);
  await startVerifiedAudio();
  flush();
  expect(screen.getByRole("alert")).toHaveTextContent("声音未能启动");
  expect(screen.getByRole("button", { name: /播放声音/ })).toBeEnabled();
  expect(screen.getByRole("button", { name: "停止" })).toBeDisabled();
  expect(audio.close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /播放声音/ }));
  await Promise.resolve();
  flush();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(audio.source.start).toHaveBeenCalledOnce();
});

it.each(["createBuffer", "createGain"] as const)(
  "closes partially initialized audio after %s fails",
  (method) => {
    const audio = audioMock();
    audio[method].mockImplementationOnce(() => {
      throw new RangeError("Audio resource unavailable");
    });
    render(() => <ForensicInstrument actions={actions()} model={stageModel()} />);
    void startVerifiedAudio();
    flush();
    expect(screen.getByRole("alert")).toHaveTextContent("声音未能启动");
    expect(screen.getByRole("button", { name: /播放声音/ })).toBeEnabled();
    expect(audio.close).toHaveBeenCalledOnce();
    expect(audio.source.start).not.toHaveBeenCalled();
    expect(audio.source.stop).toHaveBeenCalledTimes(method === "createGain" ? 1 : 0);
  },
);

it.each(["resume", "start"] as const)(
  "cleans up and reports an error when playback %s fails",
  async (method) => {
    const audio = audioMock();
    if (method === "resume") {
      audio.resume.mockRejectedValueOnce(new Error("Audio device unavailable"));
    } else {
      audio.source.start.mockImplementationOnce(() => {
        throw new Error("Audio source unavailable");
      });
    }
    render(() => <ForensicInstrument actions={actions()} model={stageModel()} />);
    await startVerifiedAudio();
    await Promise.resolve();
    await Promise.resolve();
    flush();
    expect(screen.getByRole("alert")).toHaveTextContent("声音未能启动");
    expect(screen.getByRole("button", { name: /播放声音/ })).toBeEnabled();
    expect(audio.source.stop).toHaveBeenCalledOnce();
    expect(audio.close).toHaveBeenCalledOnce();
  },
);

it("does not start a resumed source after leaving the stage", async () => {
  const audio = audioMock({ deferResume: true });
  const [model, setModel] = createSignal(stageModel());
  render(() => <ForensicInstrument actions={actions()} model={model()} />);
  await startVerifiedAudio();
  setModel(stageModel(5));
  flush();
  audio.resumePlayback();
  await Promise.resolve();
  expect(audio.source.start).not.toHaveBeenCalled();
  expect(audio.source.stop).toHaveBeenCalledOnce();
  expect(audio.close).toHaveBeenCalledOnce();
});

it("keeps the selected sample playing through a draft save or adopted verdict update", async () => {
  const audio = audioMock();
  const [model, setModel] = createSignal(stageModel());
  render(() => <ForensicInstrument actions={actions()} model={model()} />);
  await startVerifiedAudio();
  setModel((previous) => ({
    ...previous,
    feedback: { ...previous.feedback, saveStatus: "saved" },
    verdicts: [{ decoder: "audio", fingerprint: [5, 101] }],
  }));
  flush();
  expect(audio.source.start).toHaveBeenCalledOnce();
  expect(audio.source.stop).not.toHaveBeenCalled();
  expect(audio.close).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "停止" })).toBeEnabled();
});

it("stops a playing source when the instrument unmounts", async () => {
  const audio = audioMock();
  const view = render(() => <ForensicInstrument actions={actions()} model={stageModel()} />);
  await startVerifiedAudio();
  view.unmount();
  expect(audio.source.stop).toHaveBeenCalledOnce();
  expect(audio.close).toHaveBeenCalledOnce();
});
