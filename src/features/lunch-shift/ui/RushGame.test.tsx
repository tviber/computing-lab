import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, expect, it, vi } from "vitest";
import { advanceRush, createRushState, RUSH_DURATION } from "../domain/rushGame";
import { RushGame, type RushStageAutomation } from "./RushGame";

const MANUAL: RushStageAutomation = {
  intake: "manual",
  kitchen: "manual",
  delivery: "manual",
  priority: null,
};

function renderManual() {
  return render(() => <RushGame automation={MANUAL} stage={1} />);
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("keeps the 60-second clock in sync with the simulated steps and pauses it", async () => {
  vi.useFakeTimers();
  renderManual();
  fireEvent.click(screen.getByRole("button", { name: "开门！我来接单" }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(screen.getByText(/59\.0s/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "暂停营业" }));
  await vi.advanceTimersByTimeAsync(5000);
  expect(screen.getByText(/59\.0s/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "继续营业" })).toBeInTheDocument();
});

it("settles every order into a terminal state at closing without leaving stove work behind", () => {
  let state = createRushState();
  const first = state.tickets[0]!;
  state = advanceRush(state, { type: "intake", id: first.id });
  state = advanceRush(state, { type: "cook", id: first.id, station: 0 });
  for (let tick = 0; tick < RUSH_DURATION; tick++) state = advanceRush(state, { type: "step" });
  expect(state.tickets.every((ticket) => ["served", "lost"].includes(ticket.status))).toBe(true);
  expect(
    state.tickets.some(
      (ticket) =>
        ticket.status === "ready" || ticket.status === "cooking" || ticket.status === "delivering",
    ),
  ).toBe(false);
});

it("lets one ticket click enter an empty stove and one pass click deliver", async () => {
  vi.useFakeTimers();
  renderManual();
  fireEvent.click(screen.getByRole("button", { name: "开门！我来接单" }));
  await vi.advanceTimersByTimeAsync(100);
  fireEvent.click(screen.getByRole("button", { name: /普通顾客 1 号/ }));
  const queuedTicket = await waitFor(() => {
    const ticket = document.querySelector(
      ".rush-stage-ticket[data-ticket-id='1']",
    ) as HTMLButtonElement | null;
    expect(ticket).toBeInTheDocument();
    return ticket!;
  });
  fireEvent.click(queuedTicket);
  await waitFor(() => {
    expect(document.querySelector(".rush-stage-burner.is-busy")).toBeInTheDocument();
    expect(document.querySelector(".rush-vfx-flame, .rush-wok-frame")).toBeInTheDocument();
    expect(document.querySelector(".rush-actor-chef.has-chef-burst")).toBeInTheDocument();
  });
  await vi.advanceTimersByTimeAsync(3800);
  expect(screen.getByText(/出锅！选票送餐/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /出餐口送出 1 号/ }));
  await vi.advanceTimersByTimeAsync(800);
  expect(screen.getAllByText(/\+\d+ 分/).length).toBeGreaterThan(0);
});

it("keeps the suspicious guest's stage controls mounted while the manual check runs", async () => {
  vi.useFakeTimers();
  const suspicious = createRushState().tickets.find((ticket) => ticket.suspicious)!;
  renderManual();
  fireEvent.click(screen.getByRole("button", { name: "开门！我来接单" }));
  await vi.advanceTimersByTimeAsync(suspicious.arrival * 100 + 100);
  const card = document.querySelector<HTMLElement>(
    `.rush-stage-request[data-request-id="${suspicious.id}"]`,
  );
  expect(card).toBeInTheDocument();
  const confirm = screen.getByRole("button", {
    name: new RegExp(`人工确认 ${suspicious.id} 号模糊订单，花费 1.2 秒`),
  });
  fireEvent.click(confirm);
  await vi.advanceTimersByTimeAsync(100);
  expect(card).toHaveClass("is-confirming");
  expect(card?.querySelector("button")).toBeDisabled();
  const mountedCard = card;
  await vi.advanceTimersByTimeAsync(500);
  expect(document.querySelector(`.rush-stage-request[data-request-id="${suspicious.id}"]`)).toBe(
    mountedCard,
  );
  expect(mountedCard).toHaveClass("is-confirming");
});

it("fills both stoves independently and keeps their event timers independent", async () => {
  vi.useFakeTimers();
  renderManual();
  fireEvent.click(screen.getByRole("button", { name: "开门！我来接单" }));
  await vi.advanceTimersByTimeAsync(5600);
  for (const id of [1, 2]) {
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`顾客 ${id} 号`) }));
    await waitFor(() =>
      expect(
        document.querySelector(`.rush-stage-ticket[data-ticket-id='${id}']`),
      ).toBeInTheDocument(),
    );
    fireEvent.click(document.querySelector(`.rush-stage-ticket[data-ticket-id='${id}']`)!);
    await vi.advanceTimersByTimeAsync(0);
  }
  expect(document.querySelectorAll(".rush-stage-burner.is-busy")).toHaveLength(2);
  expect(document.querySelectorAll(".rush-vfx-flame, .rush-wok-frame").length).toBeGreaterThan(0);
});

it("does not steal shortcuts from editable fields", async () => {
  vi.useFakeTimers();
  renderManual();
  fireEvent.click(screen.getByRole("button", { name: "开门！我来接单" }));
  await vi.advanceTimersByTimeAsync(100);
  const input = document.createElement("input");
  document.body.append(input);
  input.focus();
  fireEvent.keyDown(input, { key: "1" });
  fireEvent.keyDown(input, { key: "p" });
  await vi.advanceTimersByTimeAsync(0);
  expect(document.querySelector(".rush-stage-request[data-request-id='1']")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "暂停营业" })).toBeInTheDocument();
  input.remove();
});
