import { fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DecodingWorkspace } from "../ui/DecodingWorkspace.tsx";
import { createDecodingPreviewActions, decodingPreviewFixtures } from "./fixtures.ts";

afterEach(() => vi.unstubAllGlobals());
const scene = (id: string) => decodingPreviewFixtures.find((f) => f.id === id)!.model;

describe("decoding fixed forensic scenes", () => {
  it.each(decodingPreviewFixtures)("renders $id without network or controller", ({ model }) => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(() => (
      <DecodingWorkspace actions={createDecodingPreviewActions(vi.fn())} model={model} />
    ));
    expect(screen.getByRole("main", { name: "解码实验区" })).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("records control intents without starting a worker", () => {
    const record = vi.fn();
    render(() => (
      <DecodingWorkspace actions={createDecodingPreviewActions(record)} model={scene("initial")} />
    ));
    fireEvent.click(screen.getByRole("button", { name: "开始破译" }));
    fireEvent.input(screen.getByLabelText("字符偏移"), { target: { value: "0" } });
    expect(record).toHaveBeenCalledWith('setControls({"shift":0})');
  });

  it("gates submission by complete artifacts", () => {
    expect(scene("initial").submission.blocker).toBeNull();
    expect(scene("files-stage").submission.blocker).toBe(
      "给三个文件各点选一种读法芯片，再提交本关。",
    );
    expect(scene("repair-stage").submission.blocker).toBe("运行解码，让三张猫图一起接受检查。");
    expect(scene("plane-stage").editor).toBeNull();
  });

  it("keeps an intro dismissed through control and save updates, then introduces the next stage", () => {
    const [model, setModel] = createSignal(scene("initial"));
    render(() => (
      <DecodingWorkspace actions={createDecodingPreviewActions(vi.fn())} model={model()} />
    ));
    fireEvent.click(screen.getByRole("button", { name: "开始破译" }));
    setModel(scene("decoded"));
    flush();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    setModel(scene("saving"));
    flush();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    setModel(scene("bits-stage"));
    flush();
    expect(screen.getByRole("dialog")).toHaveTextContent("把分组拧对");
    fireEvent.click(screen.getByRole("button", { name: "开始破译" }));
    setModel(scene("initial"));
    flush();
    fireEvent.click(screen.getByRole("button", { name: "开始破译" }));
    expect(document.querySelector(".decoding-first-pulse")).not.toBeInTheDocument();
  });
});
