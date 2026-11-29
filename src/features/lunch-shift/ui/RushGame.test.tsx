import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, expect, it, vi } from "vitest";
import { RushGame } from "./RushGame";
import { advanceRush, createRushState, RUSH_DURATION } from "../domain/rushGame";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("keeps the 60-second clock in sync with the simulated steps and pauses it", async () => {
  vi.useFakeTimers();
  render(() => <RushGame />);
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

it("uses the same stage controls for click-and-serve, suspicious confirmation, and visible event feedback", async () => {
  vi.useFakeTimers();
  render(() => <RushGame />);
  fireEvent.click(screen.getByRole("button", { name: "开门！我来接单" }));
  await vi.advanceTimersByTimeAsync(100);
  const firstGuest = screen.getByRole("button", { name: /普通顾客 1 号/ });
  expect(firstGuest).toBeEnabled();
  fireEvent.click(firstGuest);
  const queuedTicket = await waitFor(() => {
    const ticket = document.querySelector(
      ".rush-stage-ticket[data-ticket-id='1']",
    ) as HTMLButtonElement | null;
    expect(ticket).toBeInTheDocument();
    return ticket!;
  });
  fireEvent.click(queuedTicket);
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "把选中的小票派进灶A" })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "把选中的小票派进灶A" }));
  await waitFor(() => {
    expect(document.querySelector(".rush-vfx-flame")).toBeInTheDocument();
    expect(document.querySelector(".rush-actor-chef.has-chef-burst")).toBeInTheDocument();
  });
  expect(document.querySelector(".rush-diorama")?.getAttribute("data-event-key")).toBe("3");
  await vi.advanceTimersByTimeAsync(3800);
  expect(screen.getByText(/出锅！选票送餐/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /普通小票 1 号.*点此出餐/ }));
  expect(screen.getAllByRole("button", { name: /出餐口送出 1 号/ })[0]!).toBeInTheDocument();
  await vi.advanceTimersByTimeAsync(800);
  expect(screen.getAllByText(/\+\d+ 分/).length).toBeGreaterThan(0);
});

it("keeps the suspicious guest's stage controls mounted while the manual check runs", async () => {
  vi.useFakeTimers();
  render(() => <RushGame />);
  fireEvent.click(screen.getByRole("button", { name: "开门！我来接单" }));
  await vi.advanceTimersByTimeAsync(19_000);
  const card = document.querySelector<HTMLElement>('.rush-stage-request[data-request-id="7"]');
  expect(card).toBeInTheDocument();
  const confirm = screen.getByRole("button", { name: /人工确认 7 号模糊订单，花费 1.2 秒/ });
  fireEvent.click(confirm);
  await vi.advanceTimersByTimeAsync(100);
  expect(card).toHaveClass("is-confirming");
  expect(card?.querySelector("button")).toBeDisabled();
  const mountedCard = card;
  await vi.advanceTimersByTimeAsync(500);
  expect(document.querySelector('.rush-stage-request[data-request-id="7"]')).toBe(mountedCard);
  expect(mountedCard).toHaveClass("is-confirming");
});

it("keeps both stove bursts and their event timers independent", async () => {
  vi.useFakeTimers();
  render(() => <RushGame />);
  fireEvent.click(screen.getByRole("button", { name: "开门！我来接单" }));
  await vi.advanceTimersByTimeAsync(4000);
  for (const [id, station] of [
    [1, "A"],
    [2, "B"],
  ] as const) {
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`顾客 ${id} 号`) }));
    await waitFor(() =>
      expect(
        document.querySelector(`.rush-stage-ticket[data-ticket-id='${id}']`),
      ).toBeInTheDocument(),
    );
    fireEvent.click(document.querySelector(`.rush-stage-ticket[data-ticket-id='${id}']`)!);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: `把选中的小票派进灶${station}` })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: `把选中的小票派进灶${station}` }));
    await vi.advanceTimersByTimeAsync(0);
  }
  expect(document.querySelectorAll(".rush-vfx-flame")).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1300);
  expect(document.querySelectorAll(".rush-vfx-flame")).toHaveLength(0);
});

it("does not steal shortcuts from editable fields", async () => {
  vi.useFakeTimers();
  render(() => <RushGame />);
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
