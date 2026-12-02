import { fireEvent, render, screen } from "@solidjs/testing-library";
import { createTooltipController } from "@ui-sdk/solid/tooltip";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Hint, HintButton, HintLayer, HintTrigger, type HintPayload } from "./Hint";

describe("Hint", () => {
  afterEach(() => vi.restoreAllMocks());

  it("opens a low-latency tooltip on focus and describes the trigger", () => {
    render(() => <Hint content="半加器：把两个 1 位输入相加。">Half Adder</Hint>);

    const trigger = screen.getByRole("button", { name: "Half Adder" });
    fireEvent.focus(trigger);

    const descriptionId = trigger.getAttribute("aria-describedby");
    expect(descriptionId).toBeTruthy();
    expect(document.getElementById(descriptionId!)).toHaveTextContent("半加器");
  });

  it("keeps an existing ui-sdk button as the trigger", () => {
    render(() => <HintButton hint="编辑组件">Edit</HintButton>);

    const trigger = screen.getByRole("button", { name: "Edit" });
    expect(trigger.tagName).toBe("BUTTON");
  });

  it("chains HintButton handlers and keeps the caller ref on the trigger", () => {
    const onClick = vi.fn();
    const onFocus = vi.fn();
    let element: HTMLButtonElement | undefined;

    render(() => (
      <HintButton
        hint="编辑组件"
        onClick={onClick}
        onFocus={onFocus}
        ref={(node) => (element = node)}
      >
        Edit
      </HintButton>
    ));

    const trigger = screen.getByRole("button", { name: "Edit" });
    expect(element).toBe(trigger);

    fireEvent.focus(trigger);
    fireEvent.click(trigger);

    expect(onFocus).toHaveBeenCalledOnce();
    expect(onClick).toHaveBeenCalledOnce();
    const descriptionId = trigger.getAttribute("aria-describedby");
    expect(descriptionId).toBeTruthy();
    expect(document.getElementById(descriptionId!)).toHaveTextContent("编辑组件");
  });

  it("makes an inline term focusable", () => {
    render(() => (
      <Hint as="abbr" content="和位">
        Sum
      </Hint>
    ));

    const term = screen.getByText("Sum");
    expect(term).toHaveAttribute("tabindex", "0");
    expect(term).toHaveAttribute("aria-describedby");
  });

  it("keeps event handlers reactive", () => {
    const onKeyDown = vi.fn();
    render(() => (
      <Hint as="div" content="调整宽度" onKeyDown={onKeyDown}>
        resize
      </Hint>
    ));

    fireEvent.keyDown(document.querySelector('[data-slot="tooltip-trigger"]')!, {
      key: "ArrowRight",
    });
    expect(onKeyDown).toHaveBeenCalledOnce();
  });

  it("portals the tip out of the trigger's text content", () => {
    render(() => <Hint content="全加器：三个 1 位输入相加。">Full Adder</Hint>);

    const trigger = screen.getByRole("button", { name: "Full Adder" });
    expect(trigger).not.toHaveTextContent("全加器");
    expect(document.body.querySelector(".ui-tooltip-content")).toHaveTextContent("全加器");
  });

  it("mounts the layer in a caller-provided container", () => {
    const mount = document.createElement("div");
    document.body.append(mount);
    render(() => (
      <Hint container={mount} content="自定义容器">
        Target
      </Hint>
    ));

    expect(mount.querySelector(".ui-tooltip-content")).toHaveTextContent("自定义容器");
    mount.remove();
  });

  it("shares one layer across triggers", () => {
    const hints = createTooltipController<HintPayload>();
    render(() => (
      <>
        <HintTrigger controller={hints} payload={{ title: "Byte 76", body: "0x4C · L" }}>
          L
        </HintTrigger>
        <HintLayer controller={hints} />
      </>
    ));

    expect(screen.getByRole("button", { name: "L" })).toBeInTheDocument();
  });

  it("closes the shared layer once scrolling moves it out of the viewport", async () => {
    const hints = createTooltipController<HintPayload>();
    render(() => (
      <>
        <div class="scroll-area">
          <HintTrigger controller={hints} payload={{ title: "Byte 76" }}>
            L
          </HintTrigger>
        </div>
        <HintLayer controller={hints} />
      </>
    ));

    hints.setOpen(true);
    const tip = document.querySelector<HTMLElement>(".ui-tooltip-content")!;
    await vi.waitFor(() => expect(tip).toHaveAttribute("data-open"));

    const rect = vi.spyOn(tip, "getBoundingClientRect").mockReturnValue({
      x: 12,
      y: -24,
      top: -24,
      right: 212,
      bottom: 140,
      left: 12,
      width: 200,
      height: 164,
      toJSON: () => ({}),
    });

    fireEvent.scroll(document.querySelector(".scroll-area")!);

    await vi.waitFor(() => expect(tip).not.toHaveAttribute("data-open"));
    rect.mockRestore();
  });

  it("keeps the shared layer open while scrolling leaves it in view", async () => {
    const hints = createTooltipController<HintPayload>();
    render(() => (
      <>
        <div class="scroll-area">
          <HintTrigger controller={hints} payload={{ title: "Byte 76" }}>
            L
          </HintTrigger>
        </div>
        <HintLayer controller={hints} />
      </>
    ));

    hints.setOpen(true);
    const tip = document.querySelector<HTMLElement>(".ui-tooltip-content")!;
    await vi.waitFor(() => expect(tip).toHaveAttribute("data-open"));

    const rect = vi.spyOn(tip, "getBoundingClientRect").mockReturnValue({
      x: 12,
      y: 24,
      top: 24,
      right: 212,
      bottom: 188,
      left: 12,
      width: 200,
      height: 164,
      toJSON: () => ({}),
    });

    fireEvent.scroll(document.querySelector(".scroll-area")!);

    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    expect(tip).toHaveAttribute("data-open");
    rect.mockRestore();
  });
});
