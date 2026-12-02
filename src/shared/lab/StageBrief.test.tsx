import { render, screen } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StageBrief } from "./StageBrief";

const HINTS = ["先看第一条", "再看第二条", "最后一条"];

function renderBrief(props: {
  attempts?: number;
  onHintOpen?: (level: number) => void;
  passed?: boolean;
}) {
  return render(() => (
    <StageBrief
      attempts={props.attempts}
      hints={HINTS}
      onHintOpen={props.onHintOpen}
      passed={props.passed}
      task="改写两条广告"
    />
  ));
}

describe("StageBrief hint disclosure", () => {
  it("unlocks hints one failure at a time", () => {
    const first = renderBrief({ attempts: 0 });
    expect(screen.getAllByText("提示")).toHaveLength(1);
    expect(first.container.textContent).toContain("还有 2 条提示");

    first.unmount();
    renderBrief({ attempts: 2 });
    expect(screen.getAllByText("提示")).toHaveLength(3);
  });

  it("keeps every hint visible when the page has no attempt record", () => {
    renderBrief({});
    expect(screen.getAllByText("提示")).toHaveLength(3);
  });

  it("keeps every hint visible after passing", () => {
    renderBrief({ attempts: 0, passed: true });
    expect(screen.getAllByText("提示")).toHaveLength(3);
    expect(screen.queryByText("还有 2 条提示")).not.toBeInTheDocument();
  });

  it("reports which hint level was opened", async () => {
    const user = userEvent.setup();
    const onHintOpen = vi.fn();
    renderBrief({ attempts: 1, onHintOpen });

    const triggers = screen.getAllByText("提示");
    await user.click(triggers[1]);
    expect(onHintOpen).toHaveBeenCalledWith(2);
  });
});
