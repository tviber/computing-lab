import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, expect, it } from "vitest";
import { createRushStateFromOrders, type RushState } from "../domain/rushGame.ts";
import { RushDiorama } from "./RushDiorama.tsx";

afterEach(cleanup);

function seeds(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `T${index}`,
    trueDish: "蛋炒饭",
    request: "蛋炒饭",
    arrival: 0,
    urgent: false,
  }));
}

function stage(initial: RushState, challengeOnly = false) {
  const [state, setState] = createSignal(initial);
  render(() => (
    <RushDiorama
      challengeOnly={challengeOnly}
      state={state}
      started={() => true}
      playing={() => false}
      automatic={() => true}
      onAction={() => {}}
      selected={() => null}
      onSelect={() => {}}
      eventPulse={() => []}
      hitstop={() => false}
    />
  ));
  return setState;
}

it("keeps a busy rack bounded and lets the player expand the remaining tickets", async () => {
  stage(createRushStateFromOrders(seeds(10)));
  expect(document.querySelectorAll(".rush-stage-ticket")).toHaveLength(6);
  fireEvent.click(screen.getByRole("button", { name: "还有 4 张" }));
  await waitFor(() => expect(document.querySelectorAll(".rush-stage-ticket")).toHaveLength(10));
  fireEvent.click(screen.getByRole("button", { name: "收起小票" }));
  await waitFor(() => expect(document.querySelectorAll(".rush-stage-ticket")).toHaveLength(6));
});

it("shows ticket phases together so the player can read the kitchen pipeline at a glance", () => {
  const state = createRushStateFromOrders(seeds(3));
  state.tickets[1] = { ...state.tickets[1]!, status: "cooking", station: 0, finish: 90 };
  state.tickets[2] = { ...state.tickets[2]!, status: "ready", station: 1 };
  stage(state);

  expect(screen.getByLabelText("厨房状态")).toHaveTextContent("待做 1");
  expect(screen.getByLabelText("厨房状态")).toHaveTextContent("锅中 1");
  expect(screen.getByLabelText("厨房状态")).toHaveTextContent("成品 1");
  expect(document.querySelector('[data-ticket-id="1"]')).toHaveAttribute("data-phase", "queued");
  expect(document.querySelector('[data-ticket-id="3"]')).toHaveAttribute("data-phase", "ready");
});

it("keeps three recognisable challenge tables and retains a recent departure before seating the next ticket", async () => {
  const state = createRushStateFromOrders(seeds(3));
  state.tick = 20;
  state.tickets[1] = { ...state.tickets[1]!, status: "lost" };
  state.events = [{ eventId: 1, ticketId: 2, tick: 15, type: "lost" }];
  const setState = stage(state, true);
  expect(document.querySelectorAll(".rush-customer-table")).toHaveLength(3);
  expect(document.querySelector("[data-table='1']")).toHaveAttribute("data-order-id", "1");
  expect(document.querySelector("[data-table='2']")).toHaveAttribute("data-order-id", "2");
  expect(screen.getByText("等太久，已离席")).toBeInTheDocument();
  expect(document.querySelectorAll(".rush-table-actor")).toHaveLength(3);

  setState({
    ...state,
    tickets: [...state.tickets, { ...createRushStateFromOrders(seeds(1)).tickets[0]!, id: 5 }],
  });
  await waitFor(() =>
    expect(document.querySelector("[data-table='2']")).toHaveAttribute("data-order-id", "2"),
  );

  setState({
    ...state,
    tick: 46,
    tickets: [...state.tickets, { ...createRushStateFromOrders(seeds(1)).tickets[0]!, id: 5 }],
  });
  await waitFor(() =>
    expect(document.querySelector("[data-table='2']")).toHaveAttribute("data-order-id", "5"),
  );
});

it("returns the chef to calm once the actual backlog clears even in a long run", async () => {
  const busy = { ...createRushStateFromOrders(seeds(5)), tick: 700, duration: 1000 };
  const setState = stage(busy);
  expect(document.querySelector(".rush-diorama")).toHaveAttribute("data-pressure", "true");
  expect(document.querySelector("[data-role='chef-panic']")).toBeInTheDocument();
  setState({ ...busy, tickets: [] });
  await waitFor(() =>
    expect(document.querySelector(".rush-diorama")).toHaveAttribute("data-pressure", "false"),
  );
  expect(document.querySelector("[data-role='chef-panic']")).not.toBeInTheDocument();
});

it("uses the sprint frame set for an urgent delivery and angry frames near the deadline", () => {
  const state = createRushStateFromOrders([{ ...seeds(1)[0], urgent: true }]);
  const ticket = state.tickets[0]!;
  stage({
    ...state,
    tick: 150,
    tickets: [{ ...ticket, status: "delivering", finish: 158 }],
  });
  expect(document.querySelector("[data-role='runner-sprint']")).toBeInTheDocument();
  expect(document.querySelector("[data-role='customer-furious']")).toBeInTheDocument();
  expect(screen.getByText("快饿坏了！")).toBeInTheDocument();
});
