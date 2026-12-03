import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, it, vi } from "vitest";
import { DINNER_SCENARIO } from "../domain/dinnerScenario";
import type { RushOrderSeed } from "../domain/rushGame";
import { finalRushSeeds } from "../domain/rushScenario";
import { referenceStoveTable } from "../domain/stove";
import { RushGame, type RushStageAutomation } from "./RushGame";

const MANUAL: RushStageAutomation = {
  intake: "manual",
  kitchen: "manual",
  delivery: "manual",
  priority: null,
};
const AUTOMATIC: RushStageAutomation = {
  intake: "auto",
  kitchen: "priority",
  delivery: "auto",
  priority: null,
  assignment: referenceStoveTable(),
};

function renderManual(seeds?: RushOrderSeed[]) {
  return render(() => <RushGame automation={MANUAL} seeds={seeds} stage={1} />);
}

function ticket(id: number) {
  const button = document.querySelector<HTMLButtonElement>(
    `.rush-stage-ticket[data-ticket-id='${id}']`,
  );
  expect(button).toBeInTheDocument();
  return button!;
}

async function cook(id: number, station: "A" | "B") {
  fireEvent.click(ticket(id));
  await vi.advanceTimersByTimeAsync(0);
  fireEvent.click(screen.getByRole("button", { name: `把选中的小票派进灶${station}` }));
  await vi.advanceTimersByTimeAsync(0);
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("keeps the 40-second clock in sync and pauses with the button", async () => {
  vi.useFakeTimers();
  renderManual();
  fireEvent.click(screen.getAllByRole("button", { name: "开门营业" })[0]!);
  await vi.advanceTimersByTimeAsync(1000);
  expect(screen.getByRole("button", { name: "1x" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText(/39\.0s/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "暂停营业" }));
  await vi.advanceTimersByTimeAsync(5000);
  expect(screen.getByText(/39\.0s/)).toBeInTheDocument();
});

it("automatically creates tickets and lets the player explicitly choose either stove", async () => {
  vi.useFakeTimers();
  renderManual();
  fireEvent.click(screen.getByRole("button", { name: "开门营业" }));
  await vi.advanceTimersByTimeAsync(100);
  expect(screen.queryByRole("button", { name: /点击接单/ })).not.toBeInTheDocument();
  fireEvent.click(ticket(1));
  await vi.advanceTimersByTimeAsync(0);
  expect(document.querySelectorAll(".rush-stage-burner.is-busy")).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "把选中的小票派进灶B" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.getByRole("button", { name: /灶B正在制作/ })).toBeInTheDocument();
  expect(document.querySelector(".rush-actor-chef.has-chef-burst")).toBeInTheDocument();
});

it("offers one-tap ticket selection, cooking, and serving on touch layouts", async () => {
  vi.useFakeTimers();
  renderManual([
    { id: "quick", request: "炒饭", trueDish: "蛋炒饭", arrival: 0, urgent: false, cook: 30 },
  ]);
  fireEvent.click(screen.getByRole("button", { name: "开门营业" }));
  await vi.advanceTimersByTimeAsync(0);

  fireEvent.click(screen.getByRole("button", { name: "选最急的小票 · 1 号" }));
  await vi.advanceTimersByTimeAsync(0);
  fireEvent.click(screen.getByRole("button", { name: "🔥 放进 A 灶 · 1 号" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.getByRole("button", { name: /灶A正在制作蛋炒饭/ })).toBeInTheDocument();

  await vi.advanceTimersByTimeAsync(6000);
  fireEvent.click(screen.getByRole("button", { name: "🥡 一键出餐 · 1 号" }));
  await vi.advanceTimersByTimeAsync(1600);
  expect(screen.getByText(/🥡 准时 1/)).toBeInTheDocument();
});

it("shows which ready table is urgent and enforces one plate per runner", async () => {
  vi.useFakeTimers();
  renderManual([
    { id: "normal", request: "炒饭", trueDish: "蛋炒饭", arrival: 0, urgent: false, cook: 30 },
    { id: "urgent", request: "加急炒饭", trueDish: "蛋炒饭", arrival: 0, urgent: true, cook: 30 },
  ]);
  fireEvent.click(screen.getByRole("button", { name: "开门营业" }));
  await vi.advanceTimersByTimeAsync(0);
  await cook(1, "A");
  await cook(2, "B");
  await vi.advanceTimersByTimeAsync(6000);
  expect(screen.getByRole("button", { name: /出餐口送出 2 号/ })).toBeEnabled();
  fireEvent.click(ticket(2));
  await vi.advanceTimersByTimeAsync(0);
  expect(ticket(1)).toBeDisabled();
  await vi.advanceTimersByTimeAsync(1600);
  expect(ticket(1)).toBeEnabled();
  fireEvent.click(ticket(1));
  await vi.advanceTimersByTimeAsync(1600);
  expect(screen.getByText(/🥡 准时 2/)).toBeInTheDocument();
});

it("automatically reserves B for fast orders and explains the decision on stage", async () => {
  vi.useFakeTimers();
  render(() => (
    <RushGame
      automation={{ ...AUTOMATIC, delivery: "manual" }}
      seeds={[
        { id: "slow1", request: "牛肉面", trueDish: "牛肉面", arrival: 0, urgent: false },
        { id: "slow2", request: "牛肉面", trueDish: "牛肉面", arrival: 0, urgent: false },
        { id: "fast", request: "加急炒饭", trueDish: "蛋炒饭", arrival: 15, urgent: true },
      ]}
      stage={2}
    />
  ));
  fireEvent.click(screen.getByRole("button", { name: "写我的分灶规则" }));
  await vi.advanceTimersByTimeAsync(0);
  fireEvent.click(screen.getByRole("button", { name: "用这版规则开门" }));
  await vi.advanceTimersByTimeAsync(100);
  expect(screen.getAllByText("B 灶先留着，给后面的快菜").length).toBeGreaterThan(0);
  expect(document.querySelectorAll(".rush-stage-burner.is-busy")).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1500);
  expect(screen.getByRole("button", { name: "灶B正在制作蛋炒饭" })).toBeInTheDocument();
});

it("runs the 40-second full-auto shift at 2x and reports a concrete recap", async () => {
  vi.useFakeTimers();
  const complete = vi.fn();
  render(() => (
    <RushGame
      automation={AUTOMATIC}
      onRunComplete={complete}
      seeds={finalRushSeeds(DINNER_SCENARIO.orders)}
      stage={4}
    />
  ));
  fireEvent.click(screen.getByRole("button", { name: "开始这一关" }));
  await vi.advanceTimersByTimeAsync(0);
  fireEvent.click(screen.getByRole("button", { name: "2x" }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(screen.getByText(/38\.0s/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "暂停营业" }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(screen.getByText(/38\.0s/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "继续营业" }));
  await vi.advanceTimersByTimeAsync(19_000);
  expect(complete).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText(/星评价/)).toBeInTheDocument();
  expect(complete.mock.calls[0]![1].strategyNotes.length).toBeGreaterThan(0);
  expect(screen.getByText(/已结束订单 10 \/ 10/)).toBeInTheDocument();
});

it("opens a stage intro, starts from the card, and removes the first-order guide after one delivery", async () => {
  vi.useFakeTimers();
  renderManual();
  expect(screen.getByRole("dialog")).toHaveTextContent("牛肉面要煮 8 秒");
  fireEvent.click(screen.getByRole("button", { name: "开门营业" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByText("点这里下锅！")).toBeInTheDocument();
  expect(document.querySelector(".rush-stage-frame.is-guide-ticket")).toBeInTheDocument();

  await cook(1, "A");
  expect(screen.queryByText("点这里下锅！")).not.toBeInTheDocument();
  expect(document.querySelector(".rush-stage-frame.is-guide-ticket")).not.toBeInTheDocument();

  await vi.advanceTimersByTimeAsync(6000);
  expect(screen.getByText("点这里端给顾客！")).toBeInTheDocument();
  expect(document.querySelector(".rush-stage-frame.is-guide-serve")).toBeInTheDocument();
  fireEvent.click(ticket(1));
  await vi.advanceTimersByTimeAsync(1600);
  expect(screen.queryByText("点这里端给顾客！")).not.toBeInTheDocument();
});

it("reopens the rule card, pauses the round, and lets the player resume", async () => {
  vi.useFakeTimers();
  renderManual();
  fireEvent.click(screen.getByRole("button", { name: "开门营业" }));
  await vi.advanceTimersByTimeAsync(1000);
  fireEvent.click(screen.getByRole("button", { name: "规则卡" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.getByRole("dialog")).toHaveTextContent("先点小票，再点灶");
  await vi.advanceTimersByTimeAsync(10_000);
  expect(screen.getByText(/39\.0s/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "继续本关" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await vi.advanceTimersByTimeAsync(2000);
  expect(screen.getByText(/37\.0s/)).toBeInTheDocument();
});

it("prepares a replay without starting its clock and exposes one start action", async () => {
  vi.useFakeTimers();
  renderManual();
  fireEvent.click(screen.getByRole("button", { name: "开门营业" }));
  await vi.advanceTimersByTimeAsync(80_000);
  expect(screen.getByText(/营业收档/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "再开一局" }));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(screen.getByText(/40\.0s/)).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "开门营业" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "开门营业" }));
  await vi.advanceTimersByTimeAsync(2000);
  expect(screen.getByText(/38\.0s/)).toBeInTheDocument();
});
