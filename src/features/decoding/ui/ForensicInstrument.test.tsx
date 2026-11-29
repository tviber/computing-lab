import { fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import type { DecodingLabActions, DecodingLabViewModel } from "../controller/viewModel.ts";
import type { PixelMatrix } from "../domain/bmp.ts";
import { AUDIO_SAMPLE_RATE, defaultControls } from "../domain/forensics.ts";
import { ForensicInstrument } from "./ForensicInstrument.tsx";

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
      files: [{ id: "E-01-A", meta: "未知采样", bytes: [0, 255, 128, 64, 192] }],
    },
    verdicts: [],
    editor: null,
    output: null,
    submission: { submitting: false, blocker: null },
    judge: null,
  };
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
});

it("offers all four bit widths and the hidden-bit alignment controls", () => {
  const act = actions();
  render(() => <ForensicInstrument actions={act} model={stageModel(2)} />);
  expect(screen.getByRole("button", { name: "5-bit" })).toBeVisible();
  expect(screen.getByRole("button", { name: "6-bit" })).toBeVisible();
  expect(screen.getByRole("button", { name: "7-bit" })).toBeVisible();
  expect(screen.getByRole("button", { name: "8-bit" })).toBeVisible();
  expect(screen.getByRole("slider", { name: "起始位偏移" })).toBeVisible();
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

it("fills every mystery file by choosing a read method chip", () => {
  const act = actions();
  render(() => <ForensicInstrument actions={act} model={stageModel()} />);
  fireEvent.click(screen.getByRole("button", { name: "E-01-A 读作 PCM 声音" }));
  flush();
  expect(act.setVerdict).toHaveBeenCalledWith(
    0,
    expect.objectContaining({ decoder: "audio", fingerprint: expect.any(Array) }),
  );
  expect(screen.getByText("1 / 1 份读法已填")).toBeVisible();
  expect(screen.getByRole("button", { name: "E-01-A 读作 PCM 声音" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

it("uses a bit-plane blank and channel chips for the x-ray scan", () => {
  const act = actions();
  render(() => <ForensicInstrument actions={act} model={stageModel(5)} />);
  fireEvent.input(screen.getByRole("spinbutton", { name: "位平面" }), {
    target: { value: "0" },
  });
  expect(act.setControls).toHaveBeenCalledWith({ bitPlane: 0 });
  fireEvent.click(screen.getByRole("button", { name: /^G$/ }));
  expect(act.setControls).toHaveBeenCalledWith({ channel: "g" });
});

it("requires a click, caps samples, and stops audio when the decoder slot changes", async () => {
  const audio = audioMock();
  render(() => <ForensicInstrument actions={actions()} model={stageModel()} />);
  fireEvent.click(screen.getByRole("button", { name: /PCM.*声音/ }));
  flush();
  expect(audio.constructor).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /播放声音/ }));
  await Promise.resolve();
  expect(audio.constructor).toHaveBeenCalledWith();
  expect(audio.createBuffer).toHaveBeenCalledWith(1, 5, AUDIO_SAMPLE_RATE);
  expect(audio.source.start).toHaveBeenCalledOnce();
  expect(audio.gain.gain.value).toBe(0.55);
  const samples = audio.copyToChannel.mock.calls[0][0] as Float32Array;
  expect(Math.max(...samples.map(Math.abs)) * audio.gain.gain.value).toBeLessThanOrEqual(0.14);
  fireEvent.click(screen.getByRole("button", { name: "静音" }));
  expect(audio.gain.gain.value).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: /TXT.*文字/ }));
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
  fireEvent.click(screen.getByRole("button", { name: /PCM.*声音/ }));
  flush();
  fireEvent.click(screen.getByRole("button", { name: /播放声音/ }));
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
    fireEvent.click(screen.getByRole("button", { name: /PCM.*声音/ }));
    flush();
    fireEvent.click(screen.getByRole("button", { name: /播放声音/ }));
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
    fireEvent.click(screen.getByRole("button", { name: /PCM.*声音/ }));
    flush();
    fireEvent.click(screen.getByRole("button", { name: /播放声音/ }));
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
  fireEvent.click(screen.getByRole("button", { name: /PCM.*声音/ }));
  flush();
  fireEvent.click(screen.getByRole("button", { name: /播放声音/ }));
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
  fireEvent.click(screen.getByRole("button", { name: /PCM.*声音/ }));
  flush();
  fireEvent.click(screen.getByRole("button", { name: /播放声音/ }));
  await Promise.resolve();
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
  fireEvent.click(screen.getByRole("button", { name: /PCM.*声音/ }));
  flush();
  fireEvent.click(screen.getByRole("button", { name: /播放声音/ }));
  await Promise.resolve();
  view.unmount();
  expect(audio.source.stop).toHaveBeenCalledOnce();
  expect(audio.close).toHaveBeenCalledOnce();
});
