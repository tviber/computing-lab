import { render, screen } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { createSignal, flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import { MathFormula } from "./MathFormula";
import { QuizChoiceGroup, QuizProgress, type QuizChoiceOption } from "./QuizChoice";

const options: QuizChoiceOption<"pow" | "swap" | "flat">[] = [
  {
    value: "pow",
    ariaLabel: "A：p 的 y 次方乘 1 减 p 的 1 减 y 次方",
    label: <MathFormula>{String.raw`p^{y}(1-p)^{1-y}`}</MathFormula>,
    note: "y=1 时剩 p，y=0 时剩 1-p。",
  },
  {
    value: "swap",
    ariaLabel: "B：p 的 1 减 y 次方乘 1 减 p 的 y 次方",
    label: <MathFormula>{String.raw`p^{1-y}(1-p)^{y}`}</MathFormula>,
    note: "指数写反了。",
  },
  { value: "flat", ariaLabel: "C：p 乘 1 减 p", label: <span>p(1-p)</span>, disabled: true },
];

describe("QuizChoiceGroup", () => {
  it("selects an option by pointer and exposes pressed state", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const [value, setValue] = createSignal<"pow" | "swap" | "flat" | null>(null);
    render(() => (
      <QuizChoiceGroup
        label="猜对概率"
        onSelect={(next) => {
          onSelect(next);
          setValue(next);
        }}
        options={options}
        prompt="哪一种写法能同时覆盖两种标签？"
        value={value()}
      />
    ));

    const correct = screen.getByRole("button", { name: /^A：/ });
    const swapped = screen.getByRole("button", { name: /^B：/ });
    const flat = screen.getByRole("button", { name: /^C：/ });
    expect(correct).toHaveAttribute("aria-pressed", "false");

    await user.click(correct);
    flush();
    expect(onSelect).toHaveBeenCalledWith("pow");
    expect(correct).toHaveAttribute("aria-pressed", "true");
    expect(correct).toHaveTextContent("已选");
    expect(correct).toHaveTextContent("y=1 时剩 p");
    expect(swapped).toHaveAttribute("aria-pressed", "false");
    expect(flat).toBeDisabled();
    expect(screen.getByRole("group", { name: "猜对概率" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "猜对概率" }).querySelector("legend")).toHaveClass(
      "sr-only",
    );
    expect(
      screen.getByRole("group", { name: "猜对概率" }).querySelector(".quiz-choice-heading"),
    ).toBeInTheDocument();
  });

  it("keeps disabled choices inert and reveals correct / incorrect feedback", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(() => (
      <QuizChoiceGroup
        correctValue="pow"
        incorrectLabel="再想想"
        label="公式选择"
        onSelect={onSelect}
        options={options}
        prompt="选一张卡片"
        reveal
        value="swap"
      />
    ));

    const [correct, swapped, flat] = screen.getAllByRole("button");
    expect(flat).toBeDisabled();
    expect(correct).toHaveAttribute("data-result", "correct");
    expect(correct).toHaveTextContent("正确");
    expect(swapped).toHaveAttribute("data-result", "incorrect");
    expect(swapped).toHaveTextContent("再想想");

    await user.click(flat);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("can keep notes visible for review", () => {
    render(() => (
      <QuizChoiceGroup
        label="复习"
        noteMode="always"
        onSelect={() => {}}
        options={options}
        prompt="看看每个选项"
        value={null}
      />
    ));

    expect(screen.getByText("指数写反了。")).toBeVisible();
  });
});

describe("QuizProgress", () => {
  it("announces a clamped score and renders solved/current dots", () => {
    const { container } = render(() => <QuizProgress label="推导进度" solved={7} total={6} />);

    expect(screen.getByRole("status")).toHaveAccessibleName("推导进度 6 / 6");
    expect(screen.getByRole("status")).toHaveTextContent("6 / 6");
    expect(container.querySelectorAll('[data-state="solved"]')).toHaveLength(6);
    expect(container.querySelectorAll('[data-state="current"]')).toHaveLength(0);
  });
});
