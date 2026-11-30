import { TestLabRuntime } from "../../../test/lab-runtime";
import { renderHook, waitFor } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeBmp, readBmpPixelOffset, type PixelMatrix } from "../domain/bmp.ts";
import { buildExtractionCode, extractionChannelFromCode } from "../domain/extractionCode.ts";
import { generatePayload, hiddenMessageOf } from "../domain/payload.ts";
import { hiddenChannelIndexForSeed, seedFor } from "../domain/rng.ts";
import { DECODING_STAGES, getDecodingStage } from "../domain/stages.ts";
import { runDecode, runDecodeWithStdout } from "../runtime/pyodideRunner.ts";
import { useDecodingLabController } from "./useDecodingLabController.ts";

vi.mock("../runtime/pyodideRunner.ts", () => ({
  BMP_HELPER: "def decode_bmp(data): return []",
  REPAIR_HELPER: "def read_int(data, start, signed=False): return 0",
  runDecode: vi.fn(),
  runDecodeWithStdout: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(runDecode).mockReset();
  vi.mocked(runDecodeWithStdout).mockReset();
});

const context = { scopeId: "c1", ready: true, userId: "stu-1" };
const payloads = Object.fromEntries(
  DECODING_STAGES.map((stage) => [
    stage.index,
    generatePayload(stage, seedFor(context.userId, "decoding", stage.index)).payload,
  ]),
);

function repairReferenceImages(): PixelMatrix[] {
  const payload = payloads[6];
  if (payload.kind !== "repair") throw new Error("missing repair fixture");
  return payload.samples.map((sample) => decodeBmp(sample.bytes));
}

function projectResponse(overrides: Record<string, unknown> = {}) {
  return new Response(
    JSON.stringify({
      currentStage: 1,
      passedStages: [],
      drafts: {},
      payloads,
      ...overrides,
    }),
    { headers: { "content-type": "application/json" } },
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function loaded() {
  const { result } = renderHook(() => useDecodingLabController(context), {
    wrapper: TestLabRuntime,
  });
  flush();
  await waitFor(() => expect(result.model.payload).toBeTruthy());
  return result;
}

const judgeResponse = (stage: number) =>
  new Response(
    JSON.stringify({
      passed: true,
      submissionId: "s1",
      currentStage: stage + 1,
      passedStages: [stage],
      parts: [],
    }),
    { headers: { "content-type": "application/json" } },
  );

describe("decoding forensic controller", () => {
  it("decodes the first note by hand and submits only the resulting artifact", async () => {
    let body: Record<string, unknown> | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init?: RequestInit) => {
        if (String(url).includes("/judge")) {
          body = JSON.parse(String(init?.body));
          return judgeResponse(1);
        }
        return projectResponse();
      }),
    );
    const result = await loaded();
    expect(result.model.editor).toBeNull();
    const initial = result.model.output?.lastRun;
    const expected = generatePayload(
      getDecodingStage(1)!,
      seedFor(context.userId, "decoding", 1),
    ).expected;
    if (!("text" in expected) || !expected.text.startsWith("LAB")) {
      throw new Error("missing crib fixture");
    }
    const decodedText = () => {
      const run = result.model.output?.lastRun;
      return run && "text" in run ? run.text : null;
    };
    for (let shift = -26; shift <= 26 && decodedText() !== expected.text; shift += 1) {
      result.actions.setControls({ shift, table: "ascii" });
      flush();
    }
    expect(decodedText()).toBe(expected.text);
    expect(initial).not.toEqual(result.model.output?.lastRun);
    expect(result.model.submission.blocker).toBeNull();
    await result.actions.submit();
    expect(body?.artifact).toEqual({ text: expected.text });
    expect(body?.conceptAnswers).toBeUndefined();
    expect(body?.controls).toMatchObject({ shift: expect.any(Number) });
    expect(runDecode).not.toHaveBeenCalled();
  });

  it("repaints the BMP as its width and channel controls change", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => projectResponse({ currentStage: 3, passedStages: [1, 2] })),
    );
    const result = await loaded();
    expect(result.model.stage?.index).toBe(3);
    expect(result.model.editor).toBeNull();
    const first = result.model.output?.lastRun;
    expect(first && "pixels" in first).toBe(true);
    result.actions.setControls({ width: 4 });
    flush();
    expect(result.model.output?.lastRun).not.toEqual(first);
    expect(result.model.submission.blocker).not.toBeNull();
    const payload = payloads[3];
    if (payload.kind !== "bmp") throw new Error("missing BMP fixture");
    result.actions.setControls({
      width: payload.width,
      offset: readBmpPixelOffset(payload.bytes),
      channels: "bgr",
      bottomUp: true,
    });
    flush();
    expect(result.model.submission.blocker).toBeNull();
  });

  it("runs Python only after stage five enters extraction mode", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => projectResponse({ currentStage: 5, passedStages: [1, 2, 3, 4] })),
    );
    vi.mocked(runDecode).mockResolvedValue("NORTH LAB 2");
    const result = await loaded();
    expect(result.model.editor).toBeNull();
    expect(result.model.output?.planePixels).toBeTruthy();
    result.actions.setControls({ bitPlane: 0, channel: "r", extraction: true });
    flush();
    expect(result.model.editor).toBeTruthy();
    const hiddenChannel = hiddenChannelIndexForSeed(seedFor(context.userId, "decoding", 5));
    const starterChannel = (hiddenChannel + 1) % 3;
    expect(result.model.editor?.source).toContain(`pixel[${starterChannel}]`);
    expect(result.model.editor?.source).not.toContain(`pixel[${hiddenChannel}]`);
    expect(extractionChannelFromCode(result.model.editor?.source ?? "")).toBe(starterChannel);
    result.actions.setCode(buildExtractionCode(hiddenChannel as 0 | 1 | 2));
    flush();
    expect(extractionChannelFromCode(result.model.editor?.source ?? "")).toBe(hiddenChannel);
    result.actions.run();
    await waitFor(() => expect(result.model.output?.lastRun).toEqual({ text: "NORTH LAB 2" }));
    expect(runDecode).toHaveBeenCalledTimes(1);
  });

  it("submits three adopted file verdicts through the unchanged judge contract", async () => {
    let body: Record<string, unknown> | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init?: RequestInit) => {
        if (String(url).includes("/judge")) {
          body = JSON.parse(String(init?.body));
          return judgeResponse(4);
        }
        return projectResponse({ currentStage: 4, passedStages: [1, 2, 3] });
      }),
    );
    const result = await loaded();
    expect(result.model.stage?.index).toBe(4);
    expect(result.model.submission.blocker).not.toBeNull();

    const expected = generatePayload(
      getDecodingStage(4)!,
      seedFor(context.userId, "decoding", 4),
    ).expected;
    if (!("verdicts" in expected)) throw new Error("missing file verdict fixture");
    expected.verdicts.forEach((verdict, index) => {
      result.actions.setVerdict(index, verdict);
    });
    flush();

    expect(result.model.submission.blocker).toBeNull();
    await result.actions.submit();
    expect(body?.artifact).toEqual({ verdicts: expected.verdicts });
  });

  it("returns three legal repair matrices together for visual feedback and submits their code", async () => {
    let body: Record<string, unknown> | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init?: RequestInit) => {
        if (String(url).includes("/judge")) {
          body = JSON.parse(String(init?.body));
          return judgeResponse(6);
        }
        return projectResponse({ currentStage: 6, passedStages: [1, 2, 3, 4, 5] });
      }),
    );
    const images = repairReferenceImages();
    vi.mocked(runDecodeWithStdout).mockResolvedValue({
      result: images,
      stdout: "width 8\nheight 8\n",
    });
    const result = await loaded();
    const carrier = payloads[5];
    expect(result.model.finalMessage).toBe(
      carrier.kind === "bmp" ? hiddenMessageOf(carrier.bytes) : null,
    );
    expect(result.model.editor?.source).toContain("def decode(data)");
    result.actions.run();
    await waitFor(() =>
      expect(result.model.output?.lastRun).toEqual({ images, stdout: expect.any(String) }),
    );
    expect(runDecodeWithStdout).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Array),
      expect.objectContaining({
        call: "[decode(sample) for sample in data]",
        preamble: expect.stringContaining("def read_int"),
      }),
    );
    expect(result.model.output?.stdout).toBe("width 8\nheight 8\n");
    expect(result.model.output?.repairDiagnostics).toHaveLength(3);
    expect(result.model.output?.repairDiagnostics.map((part) => part.ok)).toEqual([
      true,
      true,
      true,
    ]);
    expect(result.model.output?.repairDiagnostics[0].header).toMatch(
      /width = 8, height = \+8, offset = (58|62|66|70)/,
    );
    expect(result.model.submission.blocker).toBeNull();
    const blockCode = `def decode(data):
    width = read_int(data, 18)
    offset = read_int(data, 10)
    return [[[width, offset, 0]]]
`;
    result.actions.setCode(blockCode);
    flush();
    result.actions.run();
    await waitFor(() =>
      expect(result.model.output?.lastRun).toEqual({ images, stdout: "width 8\nheight 8\n" }),
    );
    await result.actions.submit();
    expect(body?.artifact).toEqual({ images });
    expect(body?.code).toBe(blockCode.trimEnd());
  });

  it("names the first remaining repair fault in the console diagnostics", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => projectResponse({ currentStage: 6, passedStages: [1, 2, 3, 4, 5] })),
    );
    const images = repairReferenceImages().map((image, index) =>
      index === 1 ? image.map((row) => row.map(([r, g, b]) => [b, g, r])) : image,
    );
    vi.mocked(runDecodeWithStdout).mockResolvedValue({ result: images, stdout: "" });
    const result = await loaded();
    result.actions.run();
    await waitFor(() => expect(result.model.output?.repairDiagnostics).toHaveLength(3));
    expect(result.model.output?.repairDiagnostics.map((part) => part.ok)).toEqual([
      true,
      false,
      true,
    ]);
    expect(result.model.output?.repairDiagnostics[1].detail).toContain("BGR");
  });

  it("shows Python errors in the run output instead of swallowing them", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => projectResponse({ currentStage: 6, passedStages: [1, 2, 3, 4, 5] })),
    );
    vi.mocked(runDecodeWithStdout).mockRejectedValue(
      new Error("IndexError: list index out of range"),
    );
    const result = await loaded();
    result.actions.run();
    await waitFor(() => expect(result.model.output?.runError).toContain("下标越界"));
    expect(result.model.output?.lastRun).toBeNull();
    expect(result.model.output?.repairDiagnostics).toEqual([]);
  });

  it("drops a repair result if its source changes while the worker is running", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => projectResponse({ currentStage: 6, passedStages: [1, 2, 3, 4, 5] })),
    );
    const slow = deferred<{ result: unknown; stdout: string }>();
    vi.mocked(runDecodeWithStdout).mockReturnValue(slow.promise);
    const result = await loaded();
    result.actions.run();
    flush();
    result.actions.setCode("def decode(data): return []");
    flush();
    slow.resolve({
      result: [[[[1, 2, 3]]], [[[1, 2, 3]]], [[[1, 2, 3]]]],
      stdout: "stale output",
    });
    await slow.promise;
    for (let i = 0; i < 5; i++) await Promise.resolve();
    flush();
    expect(result.model.output?.lastRun).toBeNull();
    expect(result.model.output?.stdout).toBeNull();
  });

  it("keeps only the newest repair run when chips change quickly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => projectResponse({ currentStage: 6, passedStages: [1, 2, 3, 4, 5] })),
    );
    const first = deferred<{ result: unknown; stdout: string }>();
    const second = deferred<{ result: unknown; stdout: string }>();
    vi.mocked(runDecodeWithStdout)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const images = repairReferenceImages();
    const result = await loaded();
    result.actions.run();
    flush();
    result.actions.setCode("def decode(data): return []");
    flush();
    result.actions.run();
    flush();
    second.resolve({ result: images, stdout: "new run" });
    await waitFor(() => expect(result.model.output?.stdout).toBe("new run"));
    first.resolve({ result: images, stdout: "stale run" });
    await first.promise;
    for (let i = 0; i < 5; i++) await Promise.resolve();
    flush();
    expect(result.model.output?.stdout).toBe("new run");
  });

  it("drops a worker result when another class loads the same stage", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => projectResponse({ currentStage: 6, passedStages: [1, 2, 3, 4, 5] })),
    );
    const [scopeId, setScopeId] = createSignal(context.scopeId);
    const pending = deferred<{ result: unknown; stdout: string }>();
    vi.mocked(runDecodeWithStdout).mockReturnValue(pending.promise);
    const { result } = renderHook(
      () => useDecodingLabController(() => ({ ...context, scopeId: scopeId() })),
      { wrapper: TestLabRuntime },
    );
    flush();
    await waitFor(() => expect(result.model.stage?.index).toBe(6));
    result.actions.run();
    flush();
    expect(result.model.editor?.running).toBe(true);
    setScopeId("another-class");
    flush();
    await waitFor(() => expect(result.model.editor?.running).toBe(false));
    pending.resolve({
      result: [[[[1, 2, 3]]], [[[1, 2, 3]]], [[[1, 2, 3]]]],
      stdout: "stale output",
    });
    await pending.promise;
    for (let i = 0; i < 5; i++) await Promise.resolve();
    flush();
    expect(result.model.output?.lastRun).toBeNull();
  });
});
