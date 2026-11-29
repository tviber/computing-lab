import { fireEvent, render, screen, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { expect, it } from "vitest";
import { CompensatePanel } from "./CompensatePanel.tsx";

function renderPanel() {
  render(() => (
    <CompensatePanel
      draft={{ code: "", compensate: null }}
      onChange={() => {}}
      onSubmit={() => {}}
      result={null}
      submitted={false}
      submitting={false}
    />
  ));
}

it("hides the no-op delta and explains a refund in plain words", () => {
  renderPanel();
  expect(screen.queryByText(/比不补偿/)).not.toBeInTheDocument();

  const card = screen.getByRole("radiogroup", { name: "R12 的补偿选择" });
  fireEvent.click(within(card).getByRole("radio", { name: "退款" }));
  flush();

  expect(screen.getByText("比不补偿：少 0.55 单差评，多花 6 元")).toBeInTheDocument();
});

it("uses the just-finished rush as the compensation context", () => {
  render(() => (
    <CompensatePanel
      draft={{ code: "", compensate: null }}
      onChange={() => {}}
      onSubmit={() => {}}
      orders={[
        { id: "M01", urgent: true, delivered: true, overtime: 10, price: 16 },
        { id: "M02", urgent: false, delivered: false, overtime: 0, price: 12 },
      ]}
      result={null}
      runReport={{
        delivered: 8,
        onTime: 7,
        late: 1,
        lost: 1,
        mistakes: 0,
        bestCombo: 4,
        score: 1200,
        terminal: true,
        total: 20,
        stars: 1,
        urgentOnTime: 1,
        urgentTotal: 2,
        strategyNotes: [],
      }}
      submitted={false}
      submitting={false}
    />
  ));
  expect(screen.getByText(/2 张问题单来自刚刚跑完的晚市结算/)).toBeInTheDocument();
  expect(screen.getByText("7")).toBeInTheDocument();
  expect(screen.getAllByText("M01").length).toBeGreaterThan(0);
  expect(screen.getAllByText("M02").length).toBeGreaterThan(0);
});

it("preserves an empty real dinner bill instead of replacing it with fixed bad orders", () => {
  render(() => (
    <CompensatePanel
      draft={{ code: "", compensate: null }}
      onChange={() => {}}
      onSubmit={() => {}}
      orders={[]}
      result={null}
      submitted={false}
      submitting={false}
    />
  ));
  expect(screen.getByText(/补偿账单为 0/)).toBeInTheDocument();
  expect(screen.queryByRole("radiogroup")).not.toBeInTheDocument();
});
