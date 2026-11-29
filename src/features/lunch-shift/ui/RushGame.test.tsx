import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, it, vi } from "vitest";
import type { RushOrderSeed } from "../domain/rushGame";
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

it("keeps the 60-second clock in sync and pauses without stealing editable shortcuts", async () => {
  vi.useFakeTimers();
  renderManual();
  fireEvent.click(screen.getByRole("button", { name: "开门！我来排班" }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(screen.getByText(/59\.0s/)).toBeInTheDocument();
  const input = document.createElement("input");
  document.body.append(input);
  fireEvent.keyDown(input, { key: "p" });
  expect(screen.getByRole("button", { name: "暂停营业" })).toBeInTheDocument();
  input.remove();
  fireEvent.click(screen.getByRole("button", { name: "暂停营业" }));
  await vi.advanceTimersByTimeAsync(5000);
  expect(screen.getByText(/59\.0s/)).toBeInTheDocument();
});

it("automatically creates tickets and lets the player explicitly choose either stove", async () => {
  vi.useFakeTimers();
  renderManual();
  fireEvent.click(screen.getByRole("button", { name: "开门！我来排班" }));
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

it("shows which ready table is urgent and enforces one plate per runner", async () => {
  vi.useFakeTimers();
  renderManual([
    { id: "normal", request: "炒饭", trueDish: "蛋炒饭", arrival: 0, urgent: false, cook: 35 },
    { id: "urgent", request: "加急炒饭", trueDish: "蛋炒饭", arrival: 0, urgent: true, cook: 35 },
  ]);
  fireEvent.click(screen.getByRole("button", { name: "开门！我来排班" }));
  await vi.advanceTimersByTimeAsync(0);
  await cook(1, "A");
  await cook(2, "B");
  await vi.advanceTimersByTimeAsync(3500);
  expect(screen.getByRole("button", { name: /出餐口送出 2 号/ })).toBeEnabled();
  fireEvent.click(ticket(2));
  await vi.advanceTimersByTimeAsync(0);
  expect(ticket(1)).toBeDisabled();
  await vi.advanceTimersByTimeAsync(800);
  expect(ticket(1)).toBeEnabled();
  fireEvent.click(ticket(1));
  await vi.advanceTimersByTimeAsync(800);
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
  fireEvent.click(screen.getByRole("button", { name: "开门，让分灶机上岗" }));
  await vi.advanceTimersByTimeAsync(100);
  expect(screen.getAllByText("预留快道，不让慢菜占坑！").length).toBeGreaterThan(0);
  expect(document.querySelectorAll(".rush-stage-burner.is-busy")).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1500);
  expect(screen.getByRole("button", { name: "灶B正在制作蛋炒饭" })).toBeInTheDocument();
});

it("runs full auto at 2x, supports keyboard pause, and reports stars with a concrete recap", async () => {
  vi.useFakeTimers();
  const complete = vi.fn();
  render(() => <RushGame automation={AUTOMATIC} onRunComplete={complete} stage={4} />);
  fireEvent.click(screen.getByRole("button", { name: "开店，全自动运行" }));
  await vi.advanceTimersByTimeAsync(0);
  fireEvent.click(screen.getByRole("button", { name: "2x" }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(screen.getByText(/58\.0s/)).toBeInTheDocument();
  fireEvent.keyDown(window, { key: "p" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(screen.getByText(/58\.0s/)).toBeInTheDocument();
  fireEvent.keyDown(window, { key: "p" });
  await vi.advanceTimersByTimeAsync(29_000);
  expect(complete).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText(/星评价/)).toBeInTheDocument();
  expect(complete.mock.calls[0]![1].strategyNotes.length).toBeGreaterThan(0);
  expect(screen.getByText(/终态订单 13 \/ 13/)).toBeInTheDocument();
});
