import { cleanup, fireEvent, render, screen, within } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, it } from "vitest";
import { expectedPrep, PREP_CASES, type PrepChoice } from "../domain/prep.ts";
import { PrepStageScene } from "./PrepStageScene.tsx";

afterEach(cleanup);

it("replays baseline and student choices against the same request", () => {
  const [table, setTable] = createSignal<PrepChoice[] | null>(null);
  render(() => <PrepStageScene prep={table()} />);
  const next = screen.getByRole("button", { name: "下一步" });
  fireEvent.click(next);
  flush();
  fireEvent.click(next);
  flush();
  expect(screen.getByRole("status")).toHaveTextContent("现煮 · 8 秒出餐");
  expect(next).toBeDisabled();

  setTable(PREP_CASES.map(expectedPrep));
  flush();
  expect(next).toBeEnabled();
  fireEvent.click(next);
  flush();
  const rack = screen.getByRole("list", { name: "保温架的三个格位" });
  expect(within(rack).getByText("剩 15 秒")).toBeInTheDocument();
  fireEvent.click(next);
  flush();
  expect(screen.getByRole("status")).toHaveTextContent("命中备料 · 2 秒出餐");
  expect(screen.getByRole("status")).toHaveTextContent("回放得分 6 分");
  expect(within(rack).getAllByText("空格")).toHaveLength(3);
});

it("shows newly prepared food expiring and subtracts a point for the spoiled portion", () => {
  const table = PREP_CASES.map(expectedPrep);
  table[3] = "牛肉面";
  render(() => <PrepStageScene prep={table} />);
  for (let index = 0; index < 3; index++) {
    fireEvent.click(screen.getByRole("button", { name: "下个场景" }));
    flush();
  }
  const next = screen.getByRole("button", { name: "下一步" });
  fireEvent.click(next);
  flush();
  fireEvent.click(next);
  flush();
  expect(screen.getByRole("status")).toHaveTextContent("过期报废：牛肉面");
  expect(screen.getByRole("status")).toHaveTextContent("回放得分 -1 分");
});
