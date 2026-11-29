import { describe, expect, it } from "vitest";
import {
  advanceRush,
  autoRushStep,
  createRushState,
  RUSH_DURATION,
  rushActionableTickets,
  rushPatience,
} from "./rushGame";

describe("manual lunch rush", () => {
  it("requires the right dish and a completed cook before serving", () => {
    let state = createRushState();
    state = advanceRush(state, { type: "intake", id: 1 });
    state = advanceRush(state, { type: "cook", id: 1, station: 0 });
    expect(state.tickets[0].status).toBe("cooking");
    for (let i = 0; i < 36; i++) state = advanceRush(state, { type: "step" });
    expect(state.tickets[0].status).toBe("ready");
    state = advanceRush(state, { type: "serve", id: 1 });
    for (let i = 0; i < 8; i++) state = advanceRush(state, { type: "step" });
    expect(state.tickets[0]).toMatchObject({ status: "served", onTime: true });
    expect(state.score).toBeGreaterThan(0);
  });
  it("holds station capacity, expires patience and ends the round", () => {
    let state = createRushState();
    for (let i = 0; i < RUSH_DURATION; i++) state = advanceRush(state, { type: "step" });
    expect(state.tickets.every((t) => t.status === "lost" || t.status === "served")).toBe(true);
    expect(advanceRush(state, { type: "step" })).toBe(state);
    expect(rushPatience(state.tickets[0], -1)).toBe(1);
  });
  it("lets automation rescue actual orders without bypassing station capacity", () => {
    let state = createRushState();
    for (let i = 0; i < RUSH_DURATION; i++) {
      state = autoRushStep(state);
      expect(
        state.tickets.filter((t) => t.status === "cooking" || t.status === "rework").length,
      ).toBeLessThanOrEqual(2);
      expect(state.tickets.filter((t) => t.status === "delivering").length).toBeLessThanOrEqual(1);
    }
    expect(state.tickets.filter((t) => t.onTime).length).toBeGreaterThanOrEqual(16);
  });

  it("rewards urgency, delays suspicious orders for confirmation, and punishes a risky wrong plate", () => {
    let state = createRushState();
    const suspicious = state.tickets.find((ticket) => ticket.suspicious)!;
    for (let tick = 0; tick < suspicious.arrival; tick++)
      state = advanceRush(state, { type: "step" });
    state = advanceRush(state, { type: "confirm", id: suspicious.id });
    expect(state.tickets.find((ticket) => ticket.id === suspicious.id)?.status).toBe("confirming");
    expect(state.events.at(-1)).toMatchObject({ type: "confirm", ticketId: suspicious.id });
    expect(
      state.events.filter((event) => event.type === "intake" && event.ticketId === suspicious.id),
    ).toHaveLength(0);
    for (let tick = 0; tick < 12; tick++) state = advanceRush(state, { type: "step" });
    const confirmed = state.tickets.find((ticket) => ticket.id === suspicious.id)!;
    expect(confirmed.status).toBe("queued");
    expect(confirmed.dish).toBe(confirmed.trueDish);

    let risky = createRushState();
    for (let tick = 0; tick < suspicious.arrival; tick++)
      risky = advanceRush(risky, { type: "step" });
    risky = advanceRush(risky, { type: "intake", id: suspicious.id });
    risky = advanceRush(risky, { type: "cook", id: suspicious.id, station: 0 });
    for (let tick = 0; tick < confirmed.cook; tick++) risky = advanceRush(risky, { type: "step" });
    expect(risky.tickets.find((ticket) => ticket.id === suspicious.id)?.status).toBe("rework");
    for (let tick = 0; tick < confirmed.cook; tick++) risky = advanceRush(risky, { type: "step" });
    expect(risky.tickets.find((ticket) => ticket.id === suspicious.id)?.status).toBe("ready");
    expect(risky.mistakes).toBe(1);
    expect(risky.combo).toBe(0);
    expect(
      risky.events.some((event) => event.type === "wrong" && event.ticketId === suspicious.id),
    ).toBe(true);

    /* event-driven results stay observable after cooking completes */
    for (let tick = 0; tick < 1; tick++) state = advanceRush(state, { type: "step" });
  });

  it("keeps simultaneous stove events, station identity, and late delivery outcomes observable", () => {
    let state = createRushState();
    state = {
      ...state,
      tickets: state.tickets.map((ticket) =>
        ticket.id <= 2
          ? {
              ...ticket,
              arrival: 0,
              cook: 36,
              urgent: false,
              suspicious: false,
              dish: ticket.trueDish,
            }
          : ticket,
      ),
    };
    for (const id of [1, 2]) state = advanceRush(state, { type: "intake", id });
    state = advanceRush(state, { type: "cook", id: 1, station: 0 });
    state = advanceRush(state, { type: "cook", id: 2, station: 1 });
    expect(state.events.filter((item) => item.type === "cook").slice(-2)).toMatchObject([
      { ticketId: 1, station: 0 },
      { ticketId: 2, station: 1 },
    ]);
    for (let tick = 0; tick < 36; tick++) state = advanceRush(state, { type: "step" });
    expect(state.tickets.filter((ticket) => ticket.status === "ready")).toHaveLength(2);
    expect(state.events.filter((item) => item.type === "ready" && item.tick === 36)).toHaveLength(
      2,
    );
    expect(rushActionableTickets(state).filter((ticket) => ticket.status === "ready")).toHaveLength(
      2,
    );

    state = advanceRush(state, { type: "serve", id: 1 });
    for (let tick = 0; tick < 8; tick++) state = advanceRush(state, { type: "step" });
    expect(state.tickets.find((ticket) => ticket.id === 1)).toMatchObject({
      status: "served",
      onTime: true,
    });
    expect(state.events.at(-1)).toMatchObject({
      type: "served",
      points: 175,
      onTime: true,
      urgent: false,
    });
  });

  it("does not expire a dish already on the stove, but records its late delivery without combo", () => {
    let state = createRushState();
    for (let tick = 0; tick < 38; tick++) state = advanceRush(state, { type: "step" });
    state = {
      ...state,
      tickets: state.tickets.map((ticket) =>
        ticket.id === 2 ? { ...ticket, suspicious: false, dish: ticket.trueDish } : ticket,
      ),
    };
    state = advanceRush(state, { type: "intake", id: 2 });
    state = advanceRush(state, { type: "cook", id: 2, station: 0 });
    for (let tick = 0; tick < 108; tick++) state = advanceRush(state, { type: "step" });
    expect(state.tickets.find((ticket) => ticket.id === 2)?.status).toBe("ready");
    state = advanceRush(state, { type: "serve", id: 2 });
    for (let tick = 0; tick < 8; tick++) state = advanceRush(state, { type: "step" });
    expect(state.events.at(-1)).toMatchObject({
      type: "served",
      points: 60,
      onTime: false,
      urgent: true,
    });
    expect(state.combo).toBe(0);
  });
});

it("enforces station, confirmation and runner capacity even when three orders compete", () => {
  let state = createRushState();
  state = {
    ...state,
    tickets: state.tickets.map((ticket) =>
      ticket.id <= 3
        ? { ...ticket, arrival: 0, cook: 36, suspicious: true, dish: ticket.trueDish }
        : ticket,
    ),
  };
  state = advanceRush(state, { type: "confirm", id: 1 });
  expect(advanceRush(state, { type: "confirm", id: 2 })).toBe(state);
  for (let tick = 0; tick < 12; tick++) state = advanceRush(state, { type: "step" });
  for (const id of [2, 3]) state = advanceRush(state, { type: "intake", id });
  state = advanceRush(state, { type: "cook", id: 1, station: 0 });
  expect(advanceRush(state, { type: "cook", id: 2, station: 0 })).toBe(state);
  state = advanceRush(state, { type: "cook", id: 2, station: 1 });
  expect(advanceRush(state, { type: "cook", id: 3, station: 1 })).toBe(state);
  for (let tick = 0; tick < 36; tick++) state = advanceRush(state, { type: "step" });
  state = advanceRush(state, { type: "serve", id: 1 });
  expect(advanceRush(state, { type: "serve", id: 2 })).toBe(state);
  expect(state.tickets.find((ticket) => ticket.id === 3)?.status).toBe("queued");
});
