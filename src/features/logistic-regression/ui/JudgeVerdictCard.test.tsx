import { render } from "@solidjs/testing-library";
import { describe, expect, it } from "vitest";
import { JudgeVerdictCard } from "./JudgeVerdictCard.tsx";

describe("JudgeVerdictCard", () => {
  it("renders inline math in the authored verdict detail", () => {
    const { container } = render(() => (
      <JudgeVerdictCard
        hasNextStage={false}
        passed
        summary={{
          parts: [],
          detail:
            "三节车厢全对，两个 $p(1-p)$ 也一起划掉了。梯度公式 $(p-y)x_j$ 是你亲手接出来的。",
        }}
      />
    ));

    const detail = container.querySelector(".logistic-regression-verdict-detail");
    expect(detail).not.toBeNull();
    expect(detail?.querySelectorAll("math")).toHaveLength(2);
    expect(
      Array.from(detail?.querySelectorAll("annotation") ?? []).map(
        (annotation) => annotation.textContent,
      ),
    ).toEqual(["p(1-p)", "(p-y)x_j"]);
    expect(detail).not.toHaveTextContent("$");
    expect(container.querySelector(".katex-error")).toBeNull();
  });
});
