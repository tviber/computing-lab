import { TestLabRuntime } from "../../../test/lab-runtime";
import { renderHook, waitFor } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { generatePayload, hiddenMessageOf } from "../domain/payload.ts";
import { seedFor } from "../domain/rng.ts";
import { DECODING_STAGES } from "../domain/stages.ts";
import { runDecode } from "../runtime/pyodideRunner.ts";
import { useDecodingLabController } from "./useDecodingLabController.ts";

vi.mock("../runtime/pyodideRunner.ts", () => ({
  BMP_HELPER: "def decode_bmp(data): return []",
  runDecode: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(runDecode).mockReset();
});

const context = { scopeId: "c1", ready: true, userId: "stu-1" };
const payloads = Object.fromEntries(
  DECODING_STAGES.map((stage) => [
    stage.index,
    generatePayload(stage, seedFor(context.userId, "decoding", stage.index)).payload,
  ]),
);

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
    result.actions.setControls({ shift: 0 });
    flush();
    const decoded = result.model.output?.lastRun;
    expect(decoded).toEqual({ text: "MOBILE" });
    expect(initial).not.toEqual(decoded);
    expect(result.model.submission.blocker).toBeNull();
    await result.actions.submit();
    expect(body?.artifact).toEqual({ text: "MOBILE" });
    expect(body?.conceptAnswers).toBeUndefined();
    expect(body?.controls).toMatchObject({ shift: 0 });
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
    result.actions.setControls({ width: 8, offset: 54, channels: "bgr", bottomUp: true });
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
    result.actions.run();
    await waitFor(() => expect(result.model.output?.lastRun).toEqual({ text: "NORTH LAB 2" }));
    expect(runDecode).toHaveBeenCalledTimes(1);
  });

  it("returns three legal repair matrices together for visual feedback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => projectResponse({ currentStage: 6, passedStages: [1, 2, 3, 4, 5] })),
    );
    const sample = [[[1, 2, 3]]];
    vi.mocked(runDecode).mockResolvedValue([sample, sample, sample]);
    const result = await loaded();
    const carrier = payloads[5];
    expect(result.model.finalMessage).toBe(
      carrier.kind === "bmp" ? hiddenMessageOf(carrier.bytes) : null,
    );
    expect(result.model.editor?.source).toContain("def decode(data)");
    result.actions.run();
    await waitFor(() =>
      expect(result.model.output?.lastRun).toEqual({ images: [sample, sample, sample] }),
    );
    expect(result.model.submission.blocker).toBeNull();
  });

  it("drops a repair result if its source changes while the worker is running", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => projectResponse({ currentStage: 6, passedStages: [1, 2, 3, 4, 5] })),
    );
    const slow = deferred<unknown>();
    vi.mocked(runDecode).mockReturnValue(slow.promise);
    const result = await loaded();
    result.actions.run();
    flush();
    result.actions.setCode("def decode(data): return []");
    flush();
    slow.resolve([[[[1, 2, 3]]], [[[1, 2, 3]]], [[[1, 2, 3]]]]);
    await slow.promise;
    for (let i = 0; i < 5; i++) await Promise.resolve();
    flush();
    expect(result.model.output?.lastRun).toBeNull();
  });

  it("drops a worker result when another class loads the same stage", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => projectResponse({ currentStage: 6, passedStages: [1, 2, 3, 4, 5] })),
    );
    const [scopeId, setScopeId] = createSignal(context.scopeId);
    const pending = deferred<unknown>();
    vi.mocked(runDecode).mockReturnValue(pending.promise);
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
    pending.resolve([[[[1, 2, 3]]], [[[1, 2, 3]]], [[[1, 2, 3]]]]);
    await pending.promise;
    for (let i = 0; i < 5; i++) await Promise.resolve();
    flush();
    expect(result.model.output?.lastRun).toBeNull();
  });
});
