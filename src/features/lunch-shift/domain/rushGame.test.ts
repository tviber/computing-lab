import { describe, expect, it } from "vitest";
import {
  advanceRush,
  automateRush,
  createRushState,
  createRushStateFromOrders,
  DELIVERY_TICKS,
  RUSH_DURATION,
  rushActionableTickets,
  rushPatience,
  rushReport,
  type RushState,
} from "./rushGame";
import { replayRushRun, type TimedRushAction } from "./rushRun";
import { finalRushSeeds, practiceRushSeeds, simulateRush } from "./rushScenario";
import { referenceStoveTable } from "./stove";
import { compensateLateOrdersFromRush } from "./compensate";

function until(state: RushState, tick: number): RushState {
  while (state.tick < tick) state = advanceRush(state, { type: "step" });
  return state;
}
describe("manual scheduling shift", () => {
  it("automatically queues arrivals; each manual action cooks or delivers", () => {
    let state = createRushState();
    expect(state.tickets[0].status).toBe("queued");
    expect(state.tickets[1].status).toBe("incoming");
    expect(advanceRush(state, { type: "serve", id: 1 })).toBe(state);
    state = advanceRush(state, { type: "cook", id: 1, station: 0 });
    state = until(state, 35);
    expect(state.tickets[0].status).toBe("ready");
    state = advanceRush(state, { type: "serve", id: 1 });
    state = until(state, 43);
    expect(state.tickets[0]).toMatchObject({ status: "served", onTime: true });
    state = until(state, 60);
    expect(state.tickets[1].status).toBe("queued");
  });
  it("has 13 orders, four gentle opening orders, and genuinely different cook times", () => {
    const state = createRushState();
    expect(state.tickets).toHaveLength(13);
    expect(state.tickets.filter((ticket) => ticket.arrival < 200)).toHaveLength(4);
    expect(new Set(state.tickets.map((ticket) => ticket.cook))).toEqual(new Set([35, 50, 75]));
    expect(
      until(state, 200)
        .tickets.slice(0, 4)
        .every((ticket) => ticket.status !== "lost"),
    ).toBe(true);
    expect(rushPatience(state.tickets[0], -1)).toBe(1);
  });
  it("exposes two avoidable slow-stove traps and awards three stars for saving them", () => {
    const baseline = simulateRush(practiceRushSeeds());
    const reserved = simulateRush(practiceRushSeeds(), referenceStoveTable());
    expect(baseline.report).toMatchObject({ onTime: 11, urgentOnTime: 1, stars: 2 });
    expect(baseline.report.strategyNotes.join(" ")).toContain("22.5 秒");
    expect(baseline.report.strategyNotes.join(" ")).toContain("37.5 秒");
    expect(reserved.report).toMatchObject({ onTime: 13, urgentOnTime: 3, stars: 3, bestCombo: 13 });
    expect(reserved.report.strategyNotes).toContain("你主动让加急单插队，避免了 2 次慢菜堵灶。");
  });
  it("makes serving order matter when the final two plates finish together", () => {
    let state = createRushState();
    while (state.tick < 560) {
      state = automateRush(
        state,
        { intake: "auto", kitchen: "priority", delivery: "auto" },
        null,
        referenceStoveTable(),
      );
      state = advanceRush(state, { type: "step" });
    }
    expect(
      state.tickets.filter((ticket) => ticket.status === "ready").map((ticket) => ticket.id),
    ).toEqual([12, 13]);
    expect(rushActionableTickets(state)[0].id).toBe(13);
    function deliver(first: number, second: number) {
      let next = advanceRush(state, { type: "serve", id: first });
      expect(advanceRush(next, { type: "serve", id: second })).toBe(next);
      next = until(next, next.tick + DELIVERY_TICKS);
      next = advanceRush(next, { type: "serve", id: second });
      return until(next, next.tick + DELIVERY_TICKS);
    }
    expect(deliver(13, 12).tickets[12].onTime).toBe(true);
    expect(deliver(12, 13).tickets[12].onTime).toBe(false);
    expect(deliver(12, 13).combo).toBe(0);
  });
  it("settles everything at closing, caps capacity, and distinguishes no-pass from one-star", () => {
    let state = createRushState();
    while (state.tick < RUSH_DURATION) {
      state = automateRush(state, { intake: "auto", kitchen: "priority", delivery: "auto" });
      expect(
        state.tickets.filter((ticket) => ticket.status === "cooking").length,
      ).toBeLessThanOrEqual(2);
      expect(
        state.tickets.filter((ticket) => ticket.status === "delivering").length,
      ).toBeLessThanOrEqual(1);
      state = advanceRush(state, { type: "step" });
    }
    expect(advanceRush(state, { type: "step" })).toBe(state);
    expect(state.tickets.every((ticket) => ["served", "lost"].includes(ticket.status))).toBe(true);
    const abandoned = until(createRushState(), RUSH_DURATION);
    expect(rushReport(abandoned).stars).toBe(0);
    const partial = {
      ...state,
      tickets: state.tickets.map((ticket) =>
        ticket.id === 13 ? { ...ticket, status: "lost" as const, onTime: false } : ticket,
      ),
    };
    expect(rushReport(partial).stars).toBe(1);
  });
  it("clamps externally controlled timings at the domain boundary", () => {
    const state = createRushStateFromOrders([
      {
        id: "x",
        request: "x",
        trueDish: "蛋炒饭",
        arrival: -100,
        cook: Number.NaN,
        patience: 0,
        urgent: false,
      },
    ]);
    expect(state.tickets[0]).toMatchObject({ arrival: 0, cook: 35, patience: 1, status: "queued" });
  });
});

describe("assignment automation", () => {
  it("continues past a waiting slow ticket so a later urgent ticket reaches B", () => {
    let state = createRushStateFromOrders([
      { id: "n1", request: "n1", trueDish: "牛肉面", arrival: 0, urgent: false },
      { id: "n2", request: "n2", trueDish: "牛肉面", arrival: 0, urgent: false },
      { id: "u", request: "u", trueDish: "蛋炒饭", arrival: 15, urgent: true },
    ]);
    state = automateRush(
      state,
      { intake: "auto", kitchen: "priority", delivery: "manual" },
      null,
      referenceStoveTable(),
    );
    expect(state.tickets[1].status).toBe("queued");
    expect(state.events.at(-1)).toMatchObject({ type: "reserve", station: 1 });
    state = until(state, 15);
    state = automateRush(
      state,
      { intake: "auto", kitchen: "priority", delivery: "manual" },
      null,
      referenceStoveTable(),
    );
    expect(state.tickets[2]).toMatchObject({ status: "cooking", station: 1, bypassedSlow: true });
  });
  it("a rule selecting an occupied stove neither overwrites the dish nor loops", () => {
    const seeds = practiceRushSeeds()
      .slice(4, 7)
      .map((seed) => ({ ...seed, arrival: 0 }));
    const state = automateRush(
      createRushStateFromOrders(seeds),
      { intake: "auto", kitchen: "priority", delivery: "auto" },
      null,
      new Array(24).fill("A"),
    );
    expect(state.tickets.filter((ticket) => ticket.status === "cooking")).toHaveLength(1);
  });
});

describe("replay and final scenarios", () => {
  it("reconstructs the manual outcome from sorted timestamped actions", () => {
    const actions: TimedRushAction[] = [
      { at: 35, type: "serve", id: 1 },
      { at: 0, type: "cook", id: 1, station: 0 },
    ];
    const { state, report } = replayRushRun(actions);
    expect(state.tick).toBe(RUSH_DURATION);
    expect(report).toMatchObject({ delivered: 1, terminal: true });
    expect(() => replayRushRun([{ at: Number.NaN, type: "serve", id: 999 }])).not.toThrow();
  });
  it("uses deterministic wording and gives urgent slow dishes enough time to cook", () => {
    const seeds = finalRushSeeds([
      { id: "F1", request: "牛肉面，加急" },
      { id: "F2", request: "炒饭，不赶时间，慢慢做" },
    ]);
    expect(seeds[0]).toMatchObject({ trueDish: "牛肉面", urgent: true, patience: 110 });
    expect(seeds[1]).toMatchObject({ trueDish: "蛋炒饭", urgent: false });
    expect(simulateRush(seeds, referenceStoveTable()).report.onTime).toBe(2);
  });
  it("derives compensation from actual deadlines and delivered timestamps", () => {
    let state = createRushStateFromOrders([
      { id: "late", request: "urgent", trueDish: "鸡腿饭", arrival: 0, urgent: true },
      { id: "lost", request: "normal", trueDish: "蛋炒饭", arrival: 0, urgent: false },
    ]);
    state = advanceRush(state, { type: "cook", id: 1, station: 0 });
    state = until(state, 65);
    state = advanceRush(state, { type: "serve", id: 1 });
    state = until(state, RUSH_DURATION);
    expect(compensateLateOrdersFromRush(state)).toEqual([
      { id: "late", urgent: true, delivered: true, overtime: 3, price: 16 },
      { id: "lost", urgent: false, delivered: false, overtime: 0, price: 12 },
    ]);
  });
});
