import { render, screen } from "@solidjs/testing-library";
import { describe, expect, it } from "vitest";
import { getStage } from "../domain/stages";
import { AnnotatedMathText, AnnotatedText } from "./CalculatorTerms";

describe("calculator term annotations", () => {
  it("explains technical labels without changing their visible spelling", () => {
    const { container } = render(() => <AnnotatedText text="Sum = XOR，Carry = AND" />);

    const terms = container.querySelectorAll<HTMLElement>(".calculator-term");
    expect(terms).toHaveLength(4);
    expect(terms[0]).toHaveTextContent("Sum");
    expect(terms[1]).toHaveTextContent("XOR");
    expect(terms[2]).toHaveTextContent("Carry");

    const descriptionId = terms[0].getAttribute("aria-describedby");
    expect(descriptionId).toBeTruthy();
    expect(document.getElementById(descriptionId!)).toHaveTextContent("和位");
    expect(document.getElementById(terms[2].getAttribute("aria-describedby")!)).toHaveTextContent(
      "进位",
    );
  });

  it("renders indexed bit variables from the lesson description as KaTeX", () => {
    const { container } = render(() => <AnnotatedMathText text={getStage(7)!.description} />);
    const formulas = Array.from(container.querySelectorAll("annotation")).map(
      (annotation) => annotation.textContent,
    );

    expect(formulas).toEqual(expect.arrayContaining(["A_0", "A_3", "B_i"]));
  });
});
