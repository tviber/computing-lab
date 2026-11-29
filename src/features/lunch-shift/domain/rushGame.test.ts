import { describe, expect, it } from "vitest";
import {
  advanceRush,
  automateRush,
  createRushState,
  createRushStateFromOrders,
  DELIVERY_TICKS,
  MANUAL_RUSH_DURATION,
  RUSH_DURATION,
  rushActionableTickets,
  rushPatience,
  rushPriorityValue,
  rushReport,
  type RushState,
} from "./rushGame.ts";
import { replayRushRun, type TimedRushAction } from "./rushRun.ts";
import { finalRushSeeds, practiceRushSeeds, simulateRush } from "./rushScenario.ts";
import { baselineStoveTable, referenceStoveTable } from "./stove.ts";
import { compensateLateOrdersFromRush } from "./compensate.ts";
import { priorityIndex, PRIORITY_TABLE_SIZE } from "./priority.ts";
import { DINNER_SCENARIO } from "./dinnerScenario.ts";

const balancedPriority = () => {
  const table = new Array<number>(PRIORITY_TABLE_SIZE);
  for (const urgent of [false, true])
    for (let wait = 0; wait <= 30; wait++)
      for (const cook of [1, 3])
        table[priorityIndex(urgent, wait, cook)] = (urgent ? 1 : 0) + (wait >= 10 ? 1 : 0);
  return table;
};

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
    state = until(state, 30);
    expect(state.tickets[0].status).toBe("ready");
    state = advanceRush(state, { type: "serve", id: 1 });
    state = until(state, 43);
    expect(state.tickets[0]).toMatchObject({ status: "served", onTime: true });
    state = until(state, 90);
    expect(state.tickets[1].status).toBe("queued");
  });
  it("runs 8 orders in 40 seconds with a three-order opening and exact 3/5/8-second cooks", () => {
    const state = createRushState();
    expect(state.tickets).toHaveLength(8);
    expect(state.duration).toBe(MANUAL_RUSH_DURATION);
    expect(createRushStateFromOrders([]).duration).toBe(RUSH_DURATION);
    expect(state.tickets.filter((ticket) => ticket.arrival < 200)).toHaveLength(3);
    expect(new Set(state.tickets.map((ticket) => ticket.cook))).toEqual(new Set([30, 50, 80]));
    expect(state.tickets.filter((ticket) => ticket.urgent)).toHaveLength(2);
    expect(state.tickets.filter((ticket) => ticket.trueDish === "牛肉面")).toHaveLength(2);
    expect(state.tickets[5]).toMatchObject({ arrival: 225, urgent: true, cook: 30 });
    expect(state.tickets[7]).toMatchObject({ arrival: 345, urgent: true, cook: 30 });
    expect(
      until(state, 250)
        .tickets.slice(0, 3)
        .every((ticket) => ticket.status !== "lost"),
    ).toBe(true);
    expect(rushPatience(state.tickets[0], -1)).toBe(1);
  });
  it("reserves B for urgent fast orders in the 40-second practice wave", () => {
    const baseline = simulateRush(practiceRushSeeds());
    const reserved = simulateRush(practiceRushSeeds(), referenceStoveTable());
    expect(baseline.report).toMatchObject({ onTime: 9, urgentOnTime: 2, stars: 1 });
    expect(baseline.report.strategyNotes.join(" ")).toContain("22.8 秒");
    expect(reserved.report).toMatchObject({ onTime: 10, urgentOnTime: 3, stars: 3 });
    expect(reserved.report.onTime).toBe(reserved.report.total);
    expect(reserved.report.urgentOnTime).toBe(reserved.report.urgentTotal);
    expect(reserved.report.strategyNotes).toContain("你让加急单先下锅，躲过了 3 次慢菜堵灶。");
  });
  it("serves one ready plate at a time even when two stoves finish together", () => {
    let state = createRushStateFromOrders([
      { id: "a", request: "a", trueDish: "蛋炒饭", arrival: 0, urgent: false },
      { id: "b", request: "b", trueDish: "蛋炒饭", arrival: 0, urgent: false },
    ]);
    state = advanceRush(state, { type: "cook", id: 1, station: 0 });
    state = advanceRush(state, { type: "cook", id: 2, station: 1 });
    state = until(state, 30);
    expect(rushActionableTickets(state).map((ticket) => ticket.id)).toEqual([1, 2]);
    const firstDelivery = advanceRush(state, { type: "serve", id: 1 });
    expect(advanceRush(firstDelivery, { type: "serve", id: 2 })).toBe(firstDelivery);
    state = until(firstDelivery, firstDelivery.tick + DELIVERY_TICKS);
    state = advanceRush(state, { type: "serve", id: 2 });
    state = until(state, state.tick + DELIVERY_TICKS);
    expect(state.tickets.map((ticket) => ticket.status)).toEqual(["served", "served"]);
  });
  it("settles everything at closing, caps capacity, and distinguishes no-pass from one-star", () => {
    let state = createRushState();
    while (state.tick < state.duration) {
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
    const abandoned = until(createRushState(), MANUAL_RUSH_DURATION);
    expect(rushReport(abandoned).stars).toBe(0);
    const partial = {
      ...state,
      tickets: state.tickets.map((ticket) =>
        ticket.id === 8 ? { ...ticket, status: "lost" as const, onTime: false } : ticket,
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
    expect(state.tickets[0]).toMatchObject({ arrival: 0, cook: 30, patience: 1, status: "queued" });
  });
});

describe("assignment automation", () => {
  it("scales wait by patience so a 2-second normal cannot outrank a just-arrived urgent", () => {
    const priority = new Array<number>(PRIORITY_TABLE_SIZE);
    for (const urgent of [false, true])
      for (let wait = 0; wait <= 30; wait++)
        for (const cook of [1, 3])
          priority[priorityIndex(urgent, wait, cook)] = wait - (urgent ? 9 : 18);
    const state = createRushStateFromOrders([
      {
        id: "normal",
        request: "normal",
        trueDish: "牛肉面",
        arrival: 0,
        urgent: false,
        patience: 340,
      },
      {
        id: "urgent",
        request: "urgent",
        trueDish: "蛋炒饭",
        arrival: 20,
        urgent: true,
        patience: 180,
      },
    ]);
    expect(rushPriorityValue(priority, state.tickets[1], 20)).toBeGreaterThan(
      rushPriorityValue(priority, state.tickets[0], 20),
    );
  });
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
  it("lets the intuitive wait-minus-deadline rule clear every urgent dinner order", () => {
    const priority = new Array<number>(PRIORITY_TABLE_SIZE);
    for (const urgent of [false, true])
      for (let wait = 0; wait <= 30; wait++)
        for (const cook of [1, 3])
          priority[priorityIndex(urgent, wait, cook)] = wait - (urgent ? 9 : 18);
    const report = simulateRush(
      finalRushSeeds(DINNER_SCENARIO.orders),
      referenceStoveTable(),
      priority,
    ).report;
    expect(report.urgentOnTime).toBe(report.urgentTotal);
    expect(report.onTime).toBe(report.total);
  });
  it("clears every dinner order with the reference stove and balanced priority", () => {
    const report = simulateRush(
      finalRushSeeds(DINNER_SCENARIO.orders),
      referenceStoveTable(),
      balancedPriority(),
    ).report;
    expect(report.onTime).toBe(report.total);
    expect(report.urgentOnTime).toBe(report.urgentTotal);
  });
  it("still lets the default stove table miss an urgent dinner order", () => {
    const report = simulateRush(
      finalRushSeeds(DINNER_SCENARIO.orders),
      baselineStoveTable(),
      null,
    ).report;
    expect(report.onTime).toBeLessThan(report.total);
    expect(report.urgentOnTime).toBeLessThan(report.urgentTotal);
  });
  it("reconstructs the manual outcome from sorted timestamped actions", () => {
    const actions: TimedRushAction[] = [
      { at: 35, type: "serve", id: 1 },
      { at: 0, type: "cook", id: 1, station: 0 },
    ];
    const { state, report } = replayRushRun(actions);
    expect(state.tick).toBe(MANUAL_RUSH_DURATION);
    expect(report).toMatchObject({ delivered: 1, terminal: true });
    expect(() => replayRushRun([{ at: Number.NaN, type: "serve", id: 999 }])).not.toThrow();
  });
  it("uses deterministic wording and gives urgent slow dishes enough time to cook", () => {
    const seeds = finalRushSeeds([
      { id: "F1", request: "牛肉面，加急" },
      { id: "F2", request: "炒饭，不赶时间，慢慢做" },
    ]);
    expect(seeds[0]).toMatchObject({ trueDish: "牛肉面", urgent: true, patience: 180 });
    expect(seeds[1]).toMatchObject({ trueDish: "蛋炒饭", urgent: false });
    const run = simulateRush(seeds, referenceStoveTable()).report;
    expect(run.onTime).toBe(2);
    expect(run.total).toBe(2);
  });
  it("derives compensation from actual deadlines and delivered timestamps", () => {
    let state = createRushStateFromOrders([
      {
        id: "late",
        request: "urgent",
        trueDish: "鸡腿饭",
        arrival: 0,
        urgent: true,
        patience: 160,
      },
      { id: "lost", request: "normal", trueDish: "蛋炒饭", arrival: 0, urgent: false },
    ]);
    state = advanceRush(state, { type: "cook", id: 1, station: 0 });
    state = until(state, 210);
    state = advanceRush(state, { type: "serve", id: 1 });
    state = until(state, state.duration);
    expect(compensateLateOrdersFromRush(state)).toEqual([
      { id: "late", urgent: true, delivered: true, overtime: 30, price: 16 },
      { id: "lost", urgent: false, delivered: false, overtime: 0, price: 12 },
    ]);
  });
});
