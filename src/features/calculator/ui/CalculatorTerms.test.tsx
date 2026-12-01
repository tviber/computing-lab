import { render, screen } from "@solidjs/testing-library";
import { describe, expect, it } from "vitest";
import { getStage } from "../domain/stages";
import { AnnotatedMathText, AnnotatedText } from "./CalculatorTerms";

describe("calculator term annotations", () => {
  it("explains technical labels without changing their visible spelling", () => {
    render(() => <AnnotatedText text="Sum = XOR，Carry = AND" />);

    expect(screen.getByText("Sum")).toHaveAttribute("title", expect.stringContaining("和位"));
    expect(screen.getByText("Carry")).toHaveAttribute("title", expect.stringContaining("进位"));
    expect(screen.getByText("XOR")).toHaveAttribute("title", expect.stringContaining("异或门"));
  });

  it("renders indexed bit variables from the lesson description as KaTeX", () => {
    const { container } = render(() => <AnnotatedMathText text={getStage(7)!.description} />);
    const formulas = Array.from(container.querySelectorAll("annotation")).map(
      (annotation) => annotation.textContent,
    );

    expect(formulas).toEqual(expect.arrayContaining(["A_0", "A_3", "B_i"]));
  });
});
