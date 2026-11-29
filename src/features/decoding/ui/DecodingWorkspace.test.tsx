import { fireEvent, render, screen } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { createDecodingPreviewActions, decodingPreviewFixtures } from "../preview/fixtures.ts";
import { DecodingWorkspace } from "./DecodingWorkspace.tsx";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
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
