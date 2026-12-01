import { fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  defaultRepairSlotValues,
  type RepairSlotId,
  type RepairSlotValues,
} from "../domain/repairCode.ts";
import { RepairCodeBlocks } from "./RepairCodeBlocks.tsx";

afterEach(() => {
  vi.useRealTimers();
});

describe("repair code blocks", () => {
  it("renders three highlighted slots and exposes their candidate chips", () => {
    render(() => (
      <RepairCodeBlocks
        onChange={() => undefined}
        onAutoRun={() => undefined}
        running={false}
        values={defaultRepairSlotValues()}
      />
    ));

    expect(screen.getByRole("region", { name: "代码积木插槽" })).toBeVisible();
    expect(screen.getByLabelText("代码积木模板")).toHaveTextContent("signed_height");
    expect(screen.getByRole("button", { name: "代码插槽 offset" })).toHaveTextContent("54");
    expect(screen.getByRole("button", { name: "代码插槽 channels" })).toHaveTextContent(
      "[b, g, r]",
    );
    expect(screen.getByRole("button", { name: "代码插槽 flip" })).toHaveTextContent("True");

    fireEvent.click(screen.getByRole("button", { name: "代码插槽 channels" }));
    flush();
    expect(screen.getByRole("group", { name: "通道顺序候选参数" })).toBeVisible();
    expect(screen.getByRole("button", { name: "候选 [r, g, b]" })).toBeVisible();
  });

  it("updates the real code immediately and debounces automatic runs", () => {
    vi.useFakeTimers();
    const [values, setValues] = createSignal<RepairSlotValues>(defaultRepairSlotValues());
    const onChange = vi.fn((id: RepairSlotId, value: string) =>
      setValues((current) => ({ ...current, [id]: value })),
    );
    const onAutoRun = vi.fn();
    render(() => (
      <RepairCodeBlocks
        onChange={onChange}
        onAutoRun={onAutoRun}
        running={false}
        values={values()}
      />
    ));

    fireEvent.click(screen.getByRole("button", { name: "代码插槽 offset" }));
    flush();
    fireEvent.click(screen.getByRole("button", { name: "候选 read_int(data, 10)" }));
    flush();
    expect(onChange).toHaveBeenCalledWith("offset", "read_int(data, 10)");
    expect(screen.getByRole("button", { name: "代码插槽 offset" })).toHaveTextContent(
      "read_int(data, 10)",
    );
    vi.advanceTimersByTime(179);
    expect(onAutoRun).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "代码插槽 channels" }));
    flush();
    fireEvent.click(screen.getByRole("button", { name: "候选 [r, g, b]" }));
    flush();
    vi.advanceTimersByTime(179);
    expect(onAutoRun).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onAutoRun).toHaveBeenCalledTimes(1);
  });
});
