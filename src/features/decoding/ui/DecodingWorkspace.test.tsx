import { fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { LabPageShell } from "../../../shared/lab/LabPageShell";
import { StageRail } from "../../../shared/lab/StageRail";
import type { DecodingLabViewModel } from "../controller/viewModel.ts";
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
  vi.unstubAllGlobals();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });
  window.sessionStorage.clear();
  window.localStorage.clear();
});

function renderWithSharedRail(model: DecodingLabViewModel, onSelect = vi.fn()) {
  const stages = model.rail.core.map((entry) => entry.stage);
  return render(() => (
    <LabPageShell
      collapsedLabel={
        model.stage ? `证据 ${String(model.stage.index).padStart(2, "0")}` : undefined
      }
      labId="decoding"
      rail={
        <StageRail
          label="解码侦探"
          onSelect={onSelect}
          passedStages={stages.filter((stage) => stage.passed).map((stage) => stage.index)}
          stageIndex={model.stage?.index ?? 1}
          stages={stages}
          unlocked={(item) => stages.some((stage) => stage.index === item.index && stage.unlocked)}
        />
      }
    >
      <DecodingWorkspace actions={createDecodingPreviewActions(() => undefined)} model={model} />
    </LabPageShell>
  ));
}

it("renders the decoding stages in the shared rail instead of the old sidebar", () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "bits-stage");
  if (!scene) throw new Error("missing bits scene");
  const onSelect = vi.fn();
  renderWithSharedRail(scene.model, onSelect);
  flush();

  expect(screen.queryByLabelText("证据板")).toBeNull();
  expect(document.querySelector(".decoding-evidence-board")).toBeNull();
  const rail = screen.getByRole("complementary", { name: "关卡进度" });
  expect(rail).toHaveTextContent("解码侦探");
  expect(rail).toHaveTextContent("还原字符编码");
  expect(rail).toHaveTextContent("找出分组边界");
  expect(within(rail).getByRole("button", { name: /还原字符编码/ })).toHaveClass("is-passed");
  expect(within(rail).getByRole("button", { name: /找出分组边界/ })).toHaveAttribute(
    "aria-current",
    "step",
  );
  expect(within(rail).getByRole("button", { name: /修复 BMP 图像/ })).toBeDisabled();
  fireEvent.click(within(rail).getByRole("button", { name: /还原字符编码/ }));
  expect(onSelect).toHaveBeenCalledWith(1);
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

it("collapses the shared rail and remembers the decoding preference", () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "initial");
  if (!scene) throw new Error("missing initial scene");
  const { container } = renderWithSharedRail(scene.model);
  flush();

  fireEvent.click(screen.getByRole("button", { name: "收起关卡栏" }));
  flush();
  expect(container.querySelector(".lab-page-grid")).toHaveClass("is-collapsed");
  expect(window.localStorage.getItem("computing-lab:lab-rail:decoding")).toBe("1");
  expect(screen.getByText("证据 01")).toBeVisible();
  expect(screen.getByRole("button", { name: "展开关卡栏" })).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "展开关卡栏" }));
  flush();
  expect(window.localStorage.getItem("computing-lab:lab-rail:decoding")).toBe("0");
  expect(screen.getByRole("button", { name: "收起关卡栏" })).toBeVisible();
});

it("opens the decoding rail as a narrow overlay and closes it with Escape", () => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: true,
      media: "(max-width: 1023px)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "initial");
  if (!scene) throw new Error("missing initial scene");
  const { container } = renderWithSharedRail(scene.model);
  flush();

  const grid = container.querySelector(".lab-page-grid");
  expect(grid).toHaveClass("is-overlay-rail");
  expect(grid).toHaveClass("is-collapsed");
  fireEvent.click(screen.getByRole("button", { name: "展开关卡栏" }));
  flush();
  expect(grid).not.toHaveClass("is-collapsed");
  expect(container.querySelector(".lab-rail-backdrop")).toBeInTheDocument();
  expect(screen.getByRole("dialog", { name: "关卡进度" })).toHaveAttribute("aria-modal", "true");

  const close = container.querySelector<HTMLButtonElement>(".lab-rail-close");
  expect(close).not.toBeNull();
  fireEvent.keyDown(close!, { key: "Escape" });
  flush();
  expect(grid).toHaveClass("is-collapsed");
  expect(container.querySelector(".lab-rail-backdrop")).toBeNull();
  expect(screen.getByRole("button", { name: "展开关卡栏" })).toBeVisible();
});

it("keeps the final intelligence after all six stages pass", () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "initial");
  if (!scene) throw new Error("missing initial scene");
  const model: DecodingLabViewModel = {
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
  };
  renderWithSharedRail(model);
  flush();

  const closed = screen.getByRole("status", { name: "取证完成" });
  expect(closed).toHaveTextContent("E–01 取证完成 · 最终情报：NORTH LAB 2");
  const rail = screen.getByRole("complementary", { name: "关卡进度" });
  const stageButtons = within(rail).getAllByRole("button");
  expect(stageButtons).toHaveLength(6);
  expect(stageButtons.every((button) => button.classList.contains("is-passed"))).toBe(true);
});

it("keeps stage six tools collapsed until opened, then overlays them at code width", () => {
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
  expect(screen.queryByRole("complementary", { name: "取证工具抽屉" })).toBeNull();
  expect(screen.queryByRole("separator", { name: "调整代码面板宽度" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: /^工具$/ }));
  flush();
  expect(screen.getByRole("complementary", { name: "取证工具抽屉" })).toBeVisible();
  expect(document.querySelector(".decoding-drawer-scrim")).toBeInTheDocument();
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
  fireEvent.click(screen.getByRole("button", { name: /^工具$/ }));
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

  expect(screen.queryByRole("region", { name: "代码积木插槽" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^工具$/ }));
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
  expect(screen.getByRole("group", { name: "通道候选参数" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "候选 G" }));
  flush();

  expect(recorded).toContain(`setCode(${buildExtractionCode(1)})`);
  expect(recorded).not.toContain("run");
  vi.advanceTimersByTime(180);
  flush();
  expect(recorded).toContain("run");
  expect(screen.getByRole("button", { name: "代码插槽 channel" })).toHaveTextContent("1");
});
