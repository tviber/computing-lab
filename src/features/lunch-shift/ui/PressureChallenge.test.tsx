import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, it, vi } from "vitest";
import { baselineStoveTable } from "../domain/stove.ts";
import { runPriorityTable, runStoveTable } from "../runtime/pyodideRunner.ts";
import { PressureChallenge } from "./PressureChallenge.tsx";

vi.mock("../runtime/pyodideRunner.ts", () => ({
  runStoveTable: vi.fn(async () => baselineStoveTable()),
  runPriorityTable: vi.fn(async () => Array<number>(124).fill(0)),
}));
vi.mock("./CodeEditor.tsx", () => ({
  CodeEditor: (props: { ariaLabel: string; value: string; onChange: (value: string) => void }) => (
    <textarea
      aria-label={props.ariaLabel}
      value={props.value}
      onInput={(event) => props.onChange(event.currentTarget.value)}
    />
  ),
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});
function mount(
  rules: {
    assignment?: ReturnType<typeof baselineStoveTable> | null;
    priority?: number[] | null;
  } = {},
) {
  return render(() => (
    <PressureChallenge
      assignment={rules.assignment ?? null}
      priority={rules.priority ?? null}
      assignCode=""
      priorityCode=""
      onBack={() => undefined}
    />
  ));
}
async function start() {
  fireEvent.click(screen.getAllByRole("button", { name: "运行 / 同种子复盘" })[0]!);
  await vi.advanceTimersByTimeAsync(0);
}
it("reuses unchanged compiled mainline rules when opening a fresh challenge", async () => {
  vi.useFakeTimers();
  vi.mocked(runStoveTable).mockClear();
  vi.mocked(runPriorityTable).mockClear();
  mount({ assignment: baselineStoveTable(), priority: Array<number>(124).fill(0) });
  await start();
  expect(runStoveTable).not.toHaveBeenCalled();
  expect(runPriorityTable).not.toHaveBeenCalled();
});

it("runs the actual stage clock and pauses, single steps and changes speed", async () => {
  vi.useFakeTimers();
  mount();
  await start();
  const stage = () => document.querySelector(".rush-diorama")!;
  expect(stage()).toHaveAttribute("data-tick", "0");
  await vi.advanceTimersByTimeAsync(1000);
  expect(stage()).toHaveAttribute("data-tick", "10");
  fireEvent.click(screen.getByRole("button", { name: "暂停营业" }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(stage()).toHaveAttribute("data-tick", "10");
  fireEvent.click(screen.getByRole("button", { name: "单步 0.1 秒" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(stage()).toHaveAttribute("data-tick", "11");
  fireEvent.click(screen.getByRole("button", { name: "4x" }));
  fireEvent.click(screen.getByRole("button", { name: "继续营业" }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(stage()).toHaveAttribute("data-tick", "51");
});
it("settles with metrics and can seek the actual failure footage then replay the seed", async () => {
  vi.useFakeTimers();
  mount();
  await start();
  fireEvent.click(screen.getByRole("button", { name: "4x" }));
  await vi.advanceTimersByTimeAsync(20000);
  expect(screen.getByRole("region", { name: "挑战结算" })).toHaveTextContent("同 seed：lunch-2026");
  expect(screen.getByText("P95 等待")).toBeInTheDocument();
  const failures = screen.getByRole("region", { name: "失单复盘" });
  fireEvent.click(failures.querySelector("button")!);
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.getByRole("slider", { name: "关键现场回放进度" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "同 seed 再开一局" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(document.querySelector(".rush-diorama")).toHaveAttribute("data-tick", "0");
  await vi.advanceTimersByTimeAsync(70000);
  expect(screen.getByRole("region", { name: "挑战结算" })).toHaveTextContent("同 seed 对比上一把");
});

it("queues edited endless rules for the next wave and keeps the running shift moving", async () => {
  vi.useFakeTimers();
  mount();
  fireEvent.change(screen.getByLabelText("挑战分布"), { target: { value: "endless-rush" } });
  await vi.advanceTimersByTimeAsync(0);
  await start();
  await vi.advanceTimersByTimeAsync(1000);
  const stage = () => Number(document.querySelector(".rush-diorama")?.getAttribute("data-tick"));
  const before = stage();
  fireEvent.click(screen.getByRole("button", { name: "运行规则 · 下一波接班" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(
    screen.getByText(/新版已排班，将在下一波启用/, { selector: ".lunch-challenge-note" }),
  ).toBeInTheDocument();
  await vi.advanceTimersByTimeAsync(1000);
  expect(stage()).toBeGreaterThan(before);
});

it("shows finite preset progress without endless reputation or recurring wave labels", async () => {
  vi.useFakeTimers();
  mount();
  await start();
  expect(screen.getByText("失单 / 晚送 0")).toBeInTheDocument();
  expect(screen.queryByText(/声誉 .*\/ 3/)).not.toBeInTheDocument();
  expect(screen.getByText("来单阶段")).toBeInTheDocument();
  await vi.advanceTimersByTimeAsync(12000);
  expect(screen.getByText("清队收尾")).toBeInTheDocument();
});
