import { fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { buildExtractionCode } from "../domain/extractionCode.ts";
import { createDecodingPreviewActions, decodingPreviewFixtures } from "../preview/fixtures.ts";
import { DecodingWorkspace } from "./DecodingWorkspace.tsx";

if (!globalThis.ResizeObserver) {
  class ResizeObserverMock implements ResizeObserver {
    constructor(_callback: ResizeObserverCallback) {}
    disconnect() {}
    observe(_target: Element, _options?: ResizeObserverOptions) {}
    unobserve(_target: Element) {}
  }
  Object.defineProperty(globalThis, "ResizeObserver", {
    configurable: true,
    value: ResizeObserverMock,
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });
  window.sessionStorage.clear();
  window.localStorage.clear();
});

it("removes the duplicate evidence topbar and uses the left stage sidebar", () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "bits-stage");
  if (!scene) throw new Error("missing bits scene");
  render(() => (
    <DecodingWorkspace
      actions={createDecodingPreviewActions(() => undefined)}
      model={scene.model}
    />
  ));
  flush();

  expect(screen.queryByLabelText("证据板")).toBeNull();
  expect(document.querySelector(".decoding-evidence-board")).toBeNull();
  const sidebar = screen.getByRole("complementary", { name: "取证关卡栏" });
  expect(sidebar).toHaveTextContent("E–01");
  expect(sidebar).toHaveTextContent("1 / 6");
  expect(screen.getByText("第一张密码纸")).toBeVisible();
  expect(screen.getByText("数字配上字符表，才变成文字。")).toBeVisible();
  expect(sidebar).toHaveTextContent("待取证");
  expect(sidebar).not.toHaveTextContent("先完成上一关");
  expect(screen.getByRole("button", { name: "收起关卡栏" })).toBeVisible();
});

it("keeps the byte microscope and instrument in one workbench scroll surface", () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "bmp-stage");
  if (!scene) throw new Error("missing bmp scene");
  render(() => (
    <DecodingWorkspace
      actions={createDecodingPreviewActions(() => undefined)}
      model={scene.model}
    />
  ));
  flush();

  const body = document.querySelector<HTMLElement>(".decoding-stage-body");
  const footer = document.querySelector<HTMLElement>(".decoding-stage-footer");
  expect(body).toContainElement(document.querySelector(".decoding-byte-panel"));
  expect(body).toContainElement(screen.getByRole("region", { name: "取证操作台" }));
  expect(body).not.toContainElement(footer);
});

it("collapses into a compact rail and expands again without covering the bench", () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "initial");
  if (!scene) throw new Error("missing initial scene");
  render(() => (
    <DecodingWorkspace
      actions={createDecodingPreviewActions(() => undefined)}
      model={scene.model}
    />
  ));
  flush();

  fireEvent.click(screen.getByRole("button", { name: "收起关卡栏" }));
  flush();
  expect(screen.getByRole("button", { name: "展开关卡栏" })).toBeVisible();
  expect(document.querySelector(".decoding-bench-grid")).toHaveClass("decoding-sidebar-collapsed");
  expect(window.localStorage.getItem("computing-lab:decoding:sidebar-collapsed")).toBe("1");

  fireEvent.click(screen.getByRole("button", { name: "展开关卡栏" }));
  flush();
  expect(screen.getByRole("button", { name: "收起关卡栏" })).toBeVisible();
  expect(window.localStorage.getItem("computing-lab:decoding:sidebar-collapsed")).toBe("0");
});

it("opens the narrow stage rail as an overlay and closes it with Escape", () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 820 });
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "initial");
  if (!scene) throw new Error("missing initial scene");
  const { container } = render(() => (
    <DecodingWorkspace
      actions={createDecodingPreviewActions(() => undefined)}
      model={scene.model}
    />
  ));
  flush();

  fireEvent.click(screen.getByRole("button", { name: "展开关卡栏" }));
  flush();
  expect(container.querySelector(".decoding-sidebar-backdrop")).toBeInTheDocument();
  expect(container.querySelector(".decoding-bench-grid")).not.toHaveClass(
    "decoding-sidebar-collapsed",
  );

  fireEvent.keyDown(window, { key: "Escape" });
  flush();
  expect(container.querySelector(".decoding-sidebar-backdrop")).toBeNull();
  expect(screen.getByRole("button", { name: "展开关卡栏" })).toBeVisible();
});

it("keeps the final intelligence in the sidebar after all six stages pass", () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "initial");
  if (!scene) throw new Error("missing initial scene");
  render(() => (
    <DecodingWorkspace
      actions={createDecodingPreviewActions(() => undefined)}
      model={{
        ...scene.model,
        finalMessage: "NORTH LAB 2",
        evidence: scene.model.evidence.map((item) => ({ ...item, passed: true })),
        rail: {
          ...scene.model.rail,
          corePassed: 6,
          core: scene.model.rail.core.map((entry) => ({
            ...entry,
            stage: { ...entry.stage, passed: true, unlocked: true },
          })),
        },
      }}
    />
  ));
  flush();

  const closed = screen.getByRole("status", { name: "取证完成" });
  expect(closed).toHaveTextContent("E–01 取证完成 · 最终情报");
  expect(closed).toHaveTextContent("NORTH LAB 2");
  expect(closed).toHaveTextContent("猫图与三份影像均已修复");
});

it("opens stage six at a wide code width and remembers a keyboard resize", () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "repair-stage");
  if (!scene) throw new Error("missing repair scene");
  render(() => (
    <DecodingWorkspace
      actions={createDecodingPreviewActions(() => undefined)}
      model={scene.model}
    />
  ));
  flush();
  const separator = screen.getByRole("separator", { name: "调整代码面板宽度" });
  expect(separator).toHaveAttribute("aria-valuenow", "672");
  fireEvent.keyDown(separator, { key: "ArrowRight" });
  flush();
  expect(separator).toHaveAttribute("aria-valuenow", "648");
  expect(window.sessionStorage.getItem("computing-lab:decoding:drawer-width")).toBe("648");
});

it("restores the per-session drag width when the stage six drawer opens", () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });
  window.sessionStorage.setItem("computing-lab:decoding:drawer-width", "590");
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "repair-stage");
  if (!scene) throw new Error("missing repair scene");
  render(() => (
    <DecodingWorkspace
      actions={createDecodingPreviewActions(() => undefined)}
      model={scene.model}
    />
  ));
  flush();
  expect(screen.getByRole("separator", { name: "调整代码面板宽度" })).toHaveAttribute(
    "aria-valuenow",
    "590",
  );
});

it("turns the tools drawer into a modal sheet on narrow screens", async () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "initial");
  if (!scene) throw new Error("missing initial scene");
  render(() => (
    <DecodingWorkspace
      actions={createDecodingPreviewActions(() => undefined)}
      model={scene.model}
    />
  ));
  flush();

  expect(screen.queryByRole("separator", { name: "调整代码面板宽度" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "工具" }));
  flush();

  const dialog = await screen.findByRole("dialog", { name: "取证工具抽屉" });
  expect(within(dialog).getByRole("button", { name: "破案笔记" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "收起工具" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "取证工具抽屉" })).not.toBeInTheDocument(),
  );

  fireEvent.click(screen.getByRole("button", { name: "工具" }));
  await screen.findByRole("dialog", { name: "取证工具抽屉" });
  fireEvent.keyDown(document, { key: "Escape" });
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "取证工具抽屉" })).not.toBeInTheDocument(),
  );
});

it("starts stage six in block mode and exposes an optional free editor switch", () => {
  vi.useFakeTimers();
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "repair-stage");
  if (!scene) throw new Error("missing repair scene");
  render(() => (
    <DecodingWorkspace
      actions={createDecodingPreviewActions(() => undefined)}
      model={scene.model}
    />
  ));
  flush();

  expect(screen.getByRole("region", { name: "代码积木插槽" })).toBeVisible();
  expect(screen.getByRole("button", { name: "代码插槽 offset" })).toBeVisible();
  expect(screen.getAllByText(/width = 8, height = [+-]8, offset = \d+/)).toHaveLength(3);

  const freeMode = screen.getByRole("switch", { name: "自由编辑模式（可选）" });
  expect(freeMode).not.toBeChecked();
  fireEvent.click(freeMode);
  flush();
  expect(freeMode).toBeChecked();
  expect(screen.queryByRole("region", { name: "代码积木插槽" })).toBeNull();

  fireEvent.click(freeMode);
  flush();
  expect(freeMode).not.toBeChecked();
  expect(screen.getByRole("region", { name: "代码积木插槽" })).toBeVisible();
});

it("fills stage five's channel slot and auto-runs the generated extraction code", () => {
  vi.useFakeTimers();
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "plane-stage");
  if (!scene) throw new Error("missing plane scene");
  const recorded: string[] = [];
  render(() => (
    <DecodingWorkspace
      actions={createDecodingPreviewActions((action) => recorded.push(action))}
      model={{
        ...scene.model,
        editor: { source: buildExtractionCode(0), running: false },
      }}
    />
  ));
  flush();

  expect(screen.getByRole("complementary", { name: "取证工具抽屉" })).toBeVisible();
  expect(screen.getByRole("region", { name: "第 5 关代码填空" })).toBeVisible();
  expect(screen.getByLabelText("通道提取代码")).toHaveTextContent("bits = [pixel[");
  expect(screen.getByRole("button", { name: "代码插槽 channel" })).toHaveTextContent("0");

  fireEvent.click(screen.getByRole("button", { name: "代码插槽 channel" }));
  flush();
  expect(screen.getByRole("group", { name: "通道候选芯片" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "候选 G" }));
  flush();

  expect(recorded).toContain(`setCode(${buildExtractionCode(1)})`);
  expect(recorded).not.toContain("run");
  vi.advanceTimersByTime(180);
  flush();
  expect(recorded).toContain("run");
  expect(screen.getByRole("button", { name: "代码插槽 channel" })).toHaveTextContent("1");
});
