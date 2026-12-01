import { fireEvent, render, screen } from "@solidjs/testing-library";
import { createTooltipController } from "@ui-sdk/solid/tooltip";
import { describe, expect, it, vi } from "vitest";
import { Hint, HintButton, HintLayer, HintTrigger, type HintPayload } from "./Hint";

describe("Hint", () => {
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
});
