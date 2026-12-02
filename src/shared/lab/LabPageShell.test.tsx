import { render, screen, waitFor } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LabPageShell, type LabResetControlsProps } from "./LabPageShell";

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

function renderShell(extra?: { collapsedLabel?: string; labId?: string }) {
  return render(() => (
    <LabPageShell
      collapsedLabel={extra?.collapsedLabel}
      labId={extra?.labId ?? "decoding"}
      rail={<nav>关卡列表</nav>}
    >
      <main>工作区</main>
    </LabPageShell>
  ));
}

describe("LabPageShell", () => {
  it("renders the rail expanded by default and collapses on toggle", async () => {
    const user = userEvent.setup();
    const { container } = renderShell();

    const grid = container.querySelector(".lab-page-grid")!;
    expect(grid.className).not.toContain("is-collapsed");
    expect(screen.getByText("关卡列表")).toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: "收起关卡栏" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const panel = document.getElementById(toggle.getAttribute("aria-controls")!);
    expect(panel).toContainElement(screen.getByText("关卡列表"));
    expect(toggle.querySelector("svg path")?.getAttribute("d")).toContain("m10-12-3 3 3 3");

    await user.click(toggle);
    expect(grid.className).toContain("is-collapsed");
    expect(screen.getByRole("button", { name: "展开关卡栏" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(toggle.querySelector("svg path")?.getAttribute("d")).toContain("m6-12 3 3-3 3");
    expect(screen.getByText("关卡列表")).toBeInTheDocument();
    await waitFor(() => expect(panel).not.toBeVisible());
    await user.keyboard("{Enter}");
    expect(panel).toBeVisible();
  });

  it("uses the shared fold direction for the narrow rail toggle", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        media: "(max-width: 960px)",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    renderShell();

    const trigger = screen.getByRole("button", { name: "展开关卡栏" });
    const chevron = trigger.querySelector(".disclosure-chevron") as HTMLElement;
    expect(chevron).toHaveAttribute("data-open", "false");

    await user.click(trigger);
    expect(screen.getByRole("button", { name: "收起关卡栏" })).toContainElement(chevron);
    expect(chevron).toHaveAttribute("data-open", "true");
  });

  it("does not steal focus when a narrow lab mounts with the rail collapsed", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        media: "(max-width: 1023px)",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    renderShell();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByRole("button", { name: "展开关卡栏" })).not.toHaveFocus();
  });

  it("opens the narrow rail as an overlay drawer with backdrop and Escape dismissal", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        media: "(max-width: 1023px)",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    const { container } = renderShell();

    const grid = container.querySelector(".lab-page-grid")!;
    expect(grid).toHaveClass("is-overlay-rail");
    expect(grid).toHaveClass("is-collapsed");

    await user.click(screen.getByRole("button", { name: "展开关卡栏" }));
    const rail = screen.getByRole("dialog", { name: "关卡进度" });
    expect(rail).toHaveAttribute("aria-modal", "true");
    expect(container.querySelector(".lab-rail-close")).toBeInTheDocument();

    await user.click(container.querySelector(".lab-rail-backdrop") as HTMLElement);
    expect(grid).toHaveClass("is-collapsed");

    await user.click(screen.getByRole("button", { name: "展开关卡栏" }));
    await user.keyboard("{Escape}");
    expect(grid).toHaveClass("is-collapsed");
  });

  it("keeps the narrow drawer mounted until its closing animation finishes", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(max-width: 1023px)",
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    const { container } = renderShell();

    await user.click(screen.getByRole("button", { name: "展开关卡栏" }));
    const grid = container.querySelector(".lab-page-grid")!;
    await user.click(screen.getByRole("button", { name: "收起关卡栏" }));

    expect(grid).toHaveClass("is-collapsed");
    expect(grid).toHaveClass("is-rail-closing");
    expect(container.querySelector(".lab-rail-backdrop")).toHaveClass("is-closing");
    await waitFor(() => expect(grid).not.toHaveClass("is-rail-closing"));
    expect(container.querySelector(".lab-rail-backdrop")).toBeNull();
  });

  it("persists the collapsed state under the lab-scoped key and restores it", async () => {
    const user = userEvent.setup();
    const first = renderShell({ labId: "decoding" });
    await user.click(screen.getByRole("button", { name: "收起关卡栏" }));
    expect(localStorage.getItem("computing-lab:lab-rail:decoding")).toBe("1");
    first.unmount();

    const second = render(() => (
      <LabPageShell labId="decoding" rail={<nav>关卡列表</nav>}>
        <main>工作区</main>
      </LabPageShell>
    ));
    expect(second.container.querySelector(".lab-page-grid")!.className).toContain("is-collapsed");
    second.unmount();

    const other = renderShell({ labId: "logistic-regression" });
    expect(other.container.querySelector(".lab-page-grid")!.className).not.toContain(
      "is-collapsed",
    );
  });

  it("shows the collapsed label", async () => {
    const user = userEvent.setup();
    render(() => (
      <LabPageShell collapsedLabel="第 3 关" labId="logistic-regression" rail={<nav>关卡列表</nav>}>
        <main>工作区</main>
      </LabPageShell>
    ));
    await user.click(screen.getByRole("button", { name: "收起关卡栏" }));
    expect(screen.getByText("第 3 关")).toBeInTheDocument();
  });

  it("confirms scoped resets and omits the controls from read-only workspaces", async () => {
    const user = userEvent.setup();
    const onReset = vi.fn(async () => true);
    const [controls, setControls] = createSignal<LabResetControlsProps | undefined>(undefined);

    render(() => (
      <LabPageShell labId="decoding" rail={<nav>关卡列表</nav>} resetControls={controls()}>
        <main>工作区</main>
      </LabPageShell>
    ));
    expect(screen.queryByRole("button", { name: "重置进度" })).toBeNull();

    setControls({
      stageIndex: 3,
      canReset: true,
      resetting: false,
      resetError: null,
      onReset,
    });

    const resetBtn = await screen.findByRole("button", { name: "重置进度" });
    await user.click(resetBtn);
    expect(screen.getByRole("alertdialog", { name: "重置实验进度" })).toBeInTheDocument();
    expect(screen.getByText("清除本关及依赖它的后续关卡记录，保留不受影响的关卡。")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(onReset).not.toHaveBeenCalled();

    await user.click(resetBtn);
    await user.click(screen.getByRole("button", { name: "确认重置" }));
    expect(onReset).toHaveBeenLastCalledWith({ scope: "stage", stageIndex: 3 });

    await user.click(resetBtn);
    await user.click(screen.getByRole("radio", { name: /重置整个实验/ }));
    await user.click(screen.getByRole("button", { name: "确认重置" }));
    expect(onReset).toHaveBeenLastCalledWith({ scope: "lab" });
  });
});
