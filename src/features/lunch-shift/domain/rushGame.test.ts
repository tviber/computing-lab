import { describe, expect, it } from "vitest";
import {
  advanceRush,
  AI_INTAKE_READ_TICKS,
  autoRushStep,
  automateRush,
  createRushState,
  createRushStateFromOrders,
  RUSH_DURATION,
  rushActionableTickets,
  rushPatience,
  rushPriorityValue,
  rushReport,
} from "./rushGame.ts";
import { priorityIndex, PRIORITY_TABLE_SIZE } from "./priority.ts";
import { replayRushRun, type TimedRushAction } from "./rushRun.ts";
import {
  finalRushSeeds,
  finalRushSeedsFromResults,
  intakeRushSeeds,
  intakeRushSeedsFromResults,
  queueRushSeeds,
} from "./rushScenario.ts";
import { compensateLateOrdersFromRush } from "./compensate.ts";

describe("manual lunch rush", () => {
  it("requires a completed cook before serving", () => {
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

  it("opens gently: four orders in the first 20 seconds and none of them leave", () => {
    let state = createRushState();
    expect(state.tickets.filter((ticket) => ticket.arrival <= 200)).toHaveLength(4);
    for (let tick = 0; tick < 200; tick++) state = advanceRush(state, { type: "step" });
    const firstFour = state.tickets.slice(0, 4);
    expect(firstFour.every((ticket) => ticket.status !== "lost")).toBe(true);
    expect(firstFour.every((ticket) => rushPatience(ticket, 199) > 0.1)).toBe(true);
  });

  it("ramps arrivals gradually after the gentle opening", () => {
    const arrivals = createRushState().tickets.map((ticket) => ticket.arrival);
    const gaps = arrivals.slice(1).map((arrival, index) => arrival - arrivals[index]!);
    expect(arrivals.slice(0, 4)).toEqual([0, 55, 120, 185]);
    expect(gaps.slice(3).every((gap, index) => index === 0 || gap <= gaps[index - 1]!)).toBe(true);
    expect(gaps[3]).toBe(25);
    expect(gaps.at(-1)).toBe(10);
  });

  it("settles every order at closing and stops the clock", () => {
    let state = createRushState();
    for (let i = 0; i < RUSH_DURATION; i++) state = advanceRush(state, { type: "step" });
    expect(state.tickets.every((ticket) => ["served", "lost"].includes(ticket.status))).toBe(true);
    expect(advanceRush(state, { type: "step" })).toBe(state);
    expect(rushReport(state)).toMatchObject({ terminal: true, total: 20 });
    expect(rushPatience(state.tickets[0], -1)).toBe(1);
  });

  it("lets automation rescue real orders without bypassing station capacity", () => {
    let state = createRushState();
    for (let i = 0; i < RUSH_DURATION; i++) {
      state = autoRushStep(state);
      expect(
        state.tickets.filter((ticket) => ticket.status === "cooking" || ticket.status === "rework")
          .length,
      ).toBeLessThanOrEqual(2);
      expect(
        state.tickets.filter((ticket) => ticket.status === "delivering").length,
      ).toBeLessThanOrEqual(1);
    }
    expect(rushReport(state).onTime).toBeGreaterThanOrEqual(16);
  });

  it("confirms an ambiguous order, then cooks the corrected dish", () => {
    let state = createRushState();
    const suspicious = state.tickets.find((ticket) => ticket.needsConfirm)!;
    for (let tick = 0; tick < suspicious.arrival; tick++) {
      state = advanceRush(state, { type: "step" });
    }
    state = advanceRush(state, { type: "confirm", id: suspicious.id });
    expect(state.tickets.find((ticket) => ticket.id === suspicious.id)?.status).toBe("confirming");
    expect(state.events.at(-1)).toMatchObject({ type: "confirm", ticketId: suspicious.id });
    for (let tick = 0; tick < 12; tick++) state = advanceRush(state, { type: "step" });
    const confirmed = state.tickets.find((ticket) => ticket.id === suspicious.id)!;
    expect(confirmed).toMatchObject({ status: "queued", dish: confirmed.trueDish });
  });

  it("carries an unconfirmed AI prediction into the pan and reworks a wrong dish", () => {
    let state = createRushStateFromOrders([
      {
        id: "P01",
        request: "2号桌鸡腿饭",
        trueDish: "鸡腿饭",
        predictedDish: "蛋炒饭",
        arrival: 0,
        urgent: false,
      },
    ]);
    state = advanceRush(state, { type: "intake", id: 1 });
    state = advanceRush(state, { type: "cook", id: 1, station: 0 });
    expect(state.tickets[0].dish).toBe("蛋炒饭");
    for (let tick = 0; tick < 49; tick++) state = advanceRush(state, { type: "step" });
    expect(state.tickets[0].status).toBe("rework");
    expect(state.mistakes).toBe(1);
    for (let tick = 0; tick < 49; tick++) state = advanceRush(state, { type: "step" });
    expect(state.tickets[0]).toMatchObject({ status: "ready", dish: "鸡腿饭" });
  });

  it("keeps simultaneous stove events, station identity, and delivery outcomes observable", () => {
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
              needsConfirm: false,
              suspicious: false,
              dish: ticket.trueDish,
              predictedDish: ticket.trueDish,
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
    expect(rushActionableTickets(state).filter((ticket) => ticket.status === "ready")).toHaveLength(
      2,
    );
    state = advanceRush(state, { type: "serve", id: 1 });
    expect(advanceRush(state, { type: "serve", id: 2 })).toBe(state);
    for (let tick = 0; tick < 8; tick++) state = advanceRush(state, { type: "step" });
    expect(state.tickets.find((ticket) => ticket.id === 1)?.status).toBe("served");
  });
});

function priorityTable(minUrgent: number): number[] {
  const table = new Array<number>(PRIORITY_TABLE_SIZE).fill(0);
  for (const urgent of [false, true]) {
    for (let wait = 0; wait <= 30; wait++) {
      for (const cook of [1, 3] as const) {
        table[priorityIndex(urgent, wait, cook)] =
          (urgent ? minUrgent : 0) + wait * 0.01 + (cook === 3 ? 0.001 : 0);
      }
    }
  }
  return table;
}

describe("automation", () => {
  it("fills both stoves with the highest priority ticket and respects capacity", () => {
    let state = createRushStateFromOrders([
      {
        id: "Q01",
        request: "normal",
        trueDish: "蛋炒饭",
        arrival: 0,
        urgent: false,
      },
      {
        id: "Q02",
        request: "urgent",
        trueDish: "牛肉面",
        arrival: 0,
        urgent: true,
      },
      {
        id: "Q03",
        request: "normal 2",
        trueDish: "鸡腿饭",
        arrival: 0,
        urgent: false,
      },
    ]);
    for (const id of [1, 2, 3]) state = advanceRush(state, { type: "intake", id });
    const table = priorityTable(100);
    state = automateRush(
      state,
      { intake: "manual", kitchen: "priority", delivery: "manual" },
      table,
    );
    expect(state.tickets.filter((ticket) => ticket.status === "cooking")).toHaveLength(2);
    expect(state.tickets.find((ticket) => ticket.id === 2)?.status).toBe("cooking");
    expect(rushPriorityValue(table, state.tickets[1]!, 0)).toBeGreaterThan(
      rushPriorityValue(table, state.tickets[0]!, 0),
    );
  });

  it("automatically asks for confirmation before queueing an uncertain ticket", () => {
    let state = createRushStateFromOrders([
      {
        id: "P06",
        request: "想快一点但不想加钱",
        trueDish: "鸡腿饭",
        predictedDish: "蛋炒饭",
        arrival: 0,
        urgent: false,
        needsConfirm: true,
        similarity: 0.54,
        margin: 0.02,
      },
    ]);
    for (let tick = 0; tick < AI_INTAKE_READ_TICKS - 1; tick++) {
      state = advanceRush(state, { type: "step" });
      state = automateRush(state, { intake: "auto", kitchen: "manual", delivery: "manual" });
    }
    expect(state.tickets[0].status).toBe("incoming");
    for (let tick = 0; tick < AI_INTAKE_READ_TICKS; tick++) {
      state = advanceRush(state, { type: "step" });
    }
    state = automateRush(state, { intake: "auto", kitchen: "manual", delivery: "manual" });
    expect(state.tickets[0]).toMatchObject({ status: "confirming", needsConfirm: true });
    for (let tick = 0; tick < 12; tick++) state = advanceRush(state, { type: "step" });
    expect(state.tickets[0]).toMatchObject({ status: "queued", dish: "鸡腿饭" });
  });
});

describe("replay", () => {
  it("reconstructs a manual round from sorted tick-stamped actions", () => {
    const actions: TimedRushAction[] = [
      { at: 36, type: "serve", id: 1 },
      { at: 0, type: "intake", id: 1 },
      { at: 0, type: "cook", id: 1, station: 0 },
    ];
    const { state, report } = replayRushRun(actions);
    expect(state.tick).toBe(RUSH_DURATION);
    expect(state.tickets[0].status).toBe("served");
    expect(report.delivered).toBe(1);
    expect(report.terminal).toBe(true);
  });

  it("ignores malformed timing instead of throwing", () => {
    const actions = [
      { at: Number.NaN, type: "serve", id: 999 },
      { at: -20, type: "intake", id: 1 },
    ] as TimedRushAction[];
    expect(() => replayRushRun(actions)).not.toThrow();
  });
});

describe("rush scenarios", () => {
  it("maps the public practice sets to stable stage orders", () => {
    expect(intakeRushSeeds()).toHaveLength(12);
    expect(intakeRushSeeds()[0]).toMatchObject({ id: "P01", arrival: 0, cook: 49 });
    expect(queueRushSeeds().map((order) => order.id)).toContain("Q12");
    expect(queueRushSeeds().every((order) => order.needsConfirm === false)).toBe(true);
  });

  it("uses the AI observation for the predicted dish and confidence numbers", () => {
    const seeds = intakeRushSeeds(
      new Map([
        [
          "P06",
          {
            predictedDish: "蛋炒饭",
            matchScores: [
              { dish: "蛋炒饭", score: 0.56 },
              { dish: "鸡腿饭", score: 0.54 },
              { dish: "牛肉面", score: 0.2 },
            ],
            similarity: 0.56,
            margin: 0.02,
            needsConfirm: true,
          },
        ],
      ]),
    );
    expect(seeds[5]).toMatchObject({
      id: "P06",
      predictedDish: "蛋炒饭",
      similarity: 0.56,
      margin: 0.02,
      needsConfirm: true,
    });
  });

  it("applies model observations to the final public order set", () => {
    const seeds = finalRushSeeds(
      [
        { id: "F01", request: "6号桌蛋炒饭，不要香菜", trueDish: "蛋炒饭", urgent: false },
        { id: "F02", request: "2号桌鸡腿饭，加急", trueDish: "鸡腿饭", urgent: true },
      ],
      new Map([
        [
          "F01",
          {
            predictedDish: "牛肉面",
            matchScores: [
              { dish: "牛肉面", score: 0.58 },
              { dish: "蛋炒饭", score: 0.55 },
              { dish: "鸡腿饭", score: 0.2 },
            ],
            similarity: 0.58,
            margin: 0.03,
            needsConfirm: true,
          },
        ],
      ]),
    );
    expect(seeds[0]).toMatchObject({
      id: "F01",
      trueDish: "蛋炒饭",
      predictedDish: "牛肉面",
      similarity: 0.58,
      margin: 0.03,
      needsConfirm: true,
    });
    expect(seeds[1]).toMatchObject({ id: "F02", predictedDish: "鸡腿饭", urgent: true });
  });

  it("carries the stage-2 confirmations into the stage-3 front desk", () => {
    const seeds = intakeRushSeedsFromResults([
      {
        id: "P06",
        ticket: { item: "蛋炒饭", note: "加蛋", table: "7", urgent: false },
        confirmed: true,
      },
      {
        id: "P10",
        ticket: { item: "牛肉面", note: "少辣", table: "6", urgent: false },
        confirmed: false,
      },
    ]);
    expect(seeds[5]).toMatchObject({
      id: "P06",
      predictedDish: "蛋炒饭",
      needsConfirm: true,
      similarity: 0.58,
      margin: 0.04,
    });
    expect(seeds[9]).toMatchObject({
      id: "P10",
      predictedDish: "牛肉面",
      needsConfirm: false,
      similarity: 1,
    });
  });

  it("reopens stage 5 from the persisted stage-4 intake rows", () => {
    const seeds = finalRushSeedsFromResults(
      [{ id: "F01", request: "6号桌蛋炒饭，加急", trueDish: "蛋炒饭", urgent: true }],
      [
        {
          id: "F01",
          ticket: { item: "牛肉面", note: "无备注", table: "6", urgent: true },
          confirmed: true,
        },
      ],
    );
    expect(seeds[0]).toMatchObject({
      id: "F01",
      trueDish: "蛋炒饭",
      predictedDish: "牛肉面",
      needsConfirm: true,
      urgent: true,
    });
  });

  it("uses the stage-4 dish and urgency metadata instead of guessing from wording", () => {
    const seeds = finalRushSeeds([
      {
        id: "F01",
        request: "老样子，别写菜名，慢慢来。",
        trueDish: "蛋炒饭",
        urgent: false,
      },
      {
        id: "F07",
        request: "照旧，不赶时间。",
        trueDish: "牛肉面",
        urgent: true,
      },
    ]);
    expect(seeds.map(({ trueDish, urgent, cook }) => ({ trueDish, urgent, cook }))).toEqual([
      { trueDish: "蛋炒饭", urgent: false, cook: 36 },
      { trueDish: "牛肉面", urgent: true, cook: 66 },
    ]);
  });

  it("turns the finished rush into compensation rows with real overtime", () => {
    let state = createRushStateFromOrders([
      {
        id: "T01",
        request: "urgent late",
        trueDish: "鸡腿饭",
        arrival: 0,
        urgent: true,
      },
      {
        id: "T02",
        request: "never delivered",
        trueDish: "蛋炒饭",
        arrival: 0,
        urgent: false,
      },
    ]);
    state = advanceRush(state, { type: "intake", id: 1 });
    state = advanceRush(state, { type: "cook", id: 1, station: 0 });
    for (let tick = 0; tick < 155; tick++) state = advanceRush(state, { type: "step" });
    state = advanceRush(state, { type: "serve", id: 1 });
    for (let tick = 0; tick < 8; tick++) state = advanceRush(state, { type: "step" });
    for (let tick = state.tick; tick < RUSH_DURATION; tick++) {
      state = advanceRush(state, { type: "step" });
    }

    expect(compensateLateOrdersFromRush(state)).toEqual([
      { id: "T01", urgent: true, delivered: true, overtime: 3, price: 16 },
      { id: "T02", urgent: false, delivered: false, overtime: 0, price: 12 },
    ]);
  });
});
