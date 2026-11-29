import { DISHES } from "./contracts.ts";
import { priorityValue } from "./priority.ts";

/** One step is 100 ms. The rush is a 60-second, three-act round. */
export const RUSH_DURATION = 600;
export const WARMUP_END = 200;
export const PEAK_END = 440;
export const COOKING_STATIONS = 2;
export const RUSH_TICK_MS = 100;
export const CONFIRM_TICKS = 12;
export const DELIVERY_TICKS = 8;
export const LATE_DELIVERY_POINTS = 60;
export const NORMAL_PATIENCE_TICKS = 230;
export const URGENT_PATIENCE_TICKS = 160;
/** Keep each customer's three AI match bars on stage long enough to read. */
export const AI_INTAKE_READ_TICKS = 18;

export type RushTicketStatus =
  | "incoming"
  | "confirming"
  | "queued"
  | "cooking"
  | "rework"
  | "ready"
  | "delivering"
  | "served"
  | "lost";

export type RushMatchScore = { dish: string; score: number };

export type RushTicket = {
  id: number;
  orderId: string;
  dish: string;
  trueDish: string;
  predictedDish: string;
  matchScores: readonly RushMatchScore[];
  similarity: number;
  margin: number;
  needsConfirm: boolean;
  request: string;
  arrival: number;
  urgent: boolean;
  cook: number;
  suspicious: boolean;
  status: RushTicketStatus;
  finish: number | null;
  station: 0 | 1 | null;
  onTime: boolean;
  deliveredAt: number | null;
  score: number;
};

export type RushEvent = {
  eventId: number;
  ticketId: number;
  tick: number;
  type:
    | "arrive"
    | "intake"
    | "confirm"
    | "confirmed"
    | "cook"
    | "ready"
    | "serve"
    | "served"
    | "rework"
    | "wrong"
    | "lost";
  points?: number;
  combo?: number;
  station?: 0 | 1;
  urgent?: boolean;
  onTime?: boolean;
};

export type RushState = {
  tick: number;
  tickets: RushTicket[];
  mistakes: number;
  combo: number;
  bestCombo: number;
  score: number;
  events: RushEvent[];
  eventId: number;
};

export type RushAction =
  | { type: "step" }
  | { type: "intake"; id: number }
  | { type: "confirm"; id: number }
  | { type: "cook"; id: number; station: 0 | 1 }
  | { type: "serve"; id: number };

export type RushOrderSeed = {
  id: string;
  request: string;
  trueDish: string;
  predictedDish?: string;
  arrival: number;
  urgent: boolean;
  cook?: number;
  matchScores?: readonly RushMatchScore[];
  similarity?: number;
  margin?: number;
  needsConfirm?: boolean;
};

export type RushAutomation = {
  intake: "manual" | "auto";
  kitchen: "manual" | "priority";
  delivery: "manual" | "auto";
};

export type RushReport = {
  delivered: number;
  onTime: number;
  late: number;
  lost: number;
  mistakes: number;
  bestCombo: number;
  score: number;
  terminal: boolean;
  total: number;
};

const generatedDish = (id: number) => DISHES[(id * 7 + Math.floor(id / 3)) % DISHES.length]!;
const menuHint = (dish: string) =>
  ({ 鸡腿饭: "一份鸡腿饭", 蛋炒饭: "一份蛋炒饭", 牛肉面: "一碗牛肉面" })[dish] ?? dish;

function cookTicksFor(dish: string): number {
  return dish === "牛肉面" ? 66 : dish === "鸡腿饭" ? 49 : 36;
}

function defaultMatchScores(dish: string): RushMatchScore[] {
  return DISHES.map((candidate) => ({
    dish: candidate,
    score: candidate === dish ? 1 : candidate === DISHES[0] ? 0.24 : 0.16,
  }));
}

function makeTicket(seed: RushOrderSeed, index: number): RushTicket {
  const predictedDish = seed.predictedDish ?? seed.trueDish;
  return {
    id: index + 1,
    orderId: seed.id,
    dish: predictedDish,
    trueDish: seed.trueDish,
    predictedDish,
    matchScores: seed.matchScores ?? defaultMatchScores(predictedDish),
    similarity: seed.similarity ?? 1,
    margin: seed.margin ?? 0.8,
    needsConfirm: seed.needsConfirm ?? false,
    arrival: seed.arrival,
    urgent: seed.urgent,
    suspicious: seed.needsConfirm ?? false,
    request: seed.request,
    cook: seed.cook ?? cookTicksFor(seed.trueDish),
    status: "incoming",
    finish: null,
    station: null,
    onTime: false,
    deliveredAt: null,
    score: 0,
  };
}

export function createRushStateFromOrders(seeds: readonly RushOrderSeed[]): RushState {
  return {
    tick: 0,
    mistakes: 0,
    combo: 0,
    bestCombo: 0,
    score: 0,
    events: [],
    eventId: 0,
    tickets: seeds.map(makeTicket),
  };
}

export function createRushState(): RushState {
  /* A deliberately gentle opening: four orders in the first 20 seconds. */
  const arrivals: Array<[number, boolean, boolean?]> = [
    [0, false],
    [55, false],
    [120, true],
    [185, false],
    [210, true],
    [234, false],
    [257, true, true],
    [279, false],
    [300, false],
    [320, true],
    [339, false],
    [357, true, true],
    [374, false],
    [390, true],
    [405, false],
    [419, true],
    [432, false, true],
    [444, true],
    [455, false],
    [465, true],
  ];
  const seeds = arrivals.map(([arrival, urgent, suspicious], index) => {
    const trueDish = generatedDish(index + 1);
    const deceptive =
      suspicious && index + 1 !== 12
        ? DISHES[(DISHES.indexOf(trueDish) + 1) % DISHES.length]!
        : trueDish;
    return {
      id: `M${String(index + 1).padStart(2, "0")}`,
      request: suspicious
        ? `呃…可能是${menuHint(deceptive)}，也可能是另一道？`
        : `${urgent ? "加急！" : "老板，"}${menuHint(trueDish)}${urgent ? "！" : "，谢谢。"}`,
      trueDish,
      predictedDish: deceptive,
      arrival,
      urgent,
      needsConfirm: Boolean(suspicious),
    } satisfies RushOrderSeed;
  });
  return createRushStateFromOrders(seeds);
}

export function rushPhase(tick: number): "warmup" | "peak" | "sprint" | "close" {
  if (tick < WARMUP_END) return "warmup";
  if (tick < PEAK_END) return "peak";
  if (tick < RUSH_DURATION) return "sprint";
  return "close";
}

export function rushDeadline(ticket: RushTicket): number {
  return ticket.arrival + (ticket.urgent ? URGENT_PATIENCE_TICKS : NORMAL_PATIENCE_TICKS);
}

export function rushPatience(ticket: RushTicket, tick: number): number {
  const budget = rushDeadline(ticket) - ticket.arrival;
  return Math.max(0, Math.min(1, 1 - (tick - ticket.arrival) / budget));
}

export function rushSecondsLeft(ticket: RushTicket, tick: number): number {
  return Math.max(0, (rushDeadline(ticket) - tick) / 10);
}

/** The keyboard and the stage share one visible reading order. */
export function rushActionableTickets(state: RushState): RushTicket[] {
  const order: Partial<Record<RushTicketStatus, number>> = { incoming: 0, ready: 1, queued: 2 };
  return state.tickets
    .filter((ticket) => ticket.arrival <= state.tick && order[ticket.status] !== undefined)
    .sort((a, b) => order[a.status]! - order[b.status]! || rushDeadline(a) - rushDeadline(b));
}

function event(
  state: RushState,
  ticketId: number,
  type: RushEvent["type"],
  tick = state.tick,
  detail: Pick<RushEvent, "points" | "combo" | "onTime" | "station"> = {},
): Pick<RushState, "events" | "eventId"> {
  const eventId = state.eventId + 1;
  const ticket = state.tickets.find((item) => item.id === ticketId);
  return {
    eventId,
    events: [
      ...state.events,
      {
        eventId,
        ticketId,
        tick,
        type,
        station: ticket?.station ?? undefined,
        urgent: ticket?.urgent,
        ...detail,
      },
    ].slice(-80),
  };
}

function updateTicket(
  state: RushState,
  id: number,
  change: Partial<RushTicket>,
  eventType?: RushEvent["type"],
  detail: Pick<RushEvent, "station"> = {},
): RushState {
  const update = eventType
    ? event(state, id, eventType, state.tick, detail)
    : { events: state.events, eventId: state.eventId };
  return {
    ...state,
    ...update,
    tickets: state.tickets.map((ticket) => (ticket.id === id ? { ...ticket, ...change } : ticket)),
  };
}

export function advanceRush(state: RushState, action: RushAction): RushState {
  if (state.tick >= RUSH_DURATION) return state;

  if (action.type === "step") {
    const tick = state.tick + 1;
    let next = { ...state, tick };
    for (const ticket of state.tickets) {
      if (ticket.arrival === tick) {
        const update = event(next, ticket.id, "arrive", tick);
        next = { ...next, ...update };
      }
    }
    for (const ticket of state.tickets) {
      let changed = ticket;
      let eventType: RushEvent["type"] | undefined;
      let detail: Pick<RushEvent, "points" | "combo" | "onTime"> = {};
      if (
        ["incoming", "confirming", "queued"].includes(ticket.status) &&
        ticket.arrival <= tick &&
        (rushPatience(ticket, tick) <= 0 || tick === RUSH_DURATION)
      ) {
        changed = { ...ticket, status: "lost", finish: null, station: null };
        next = { ...next, combo: 0 };
        eventType = "lost";
      } else if (ticket.status === "confirming" && tick >= (ticket.finish ?? Infinity)) {
        changed = {
          ...ticket,
          status: "queued",
          suspicious: false,
          needsConfirm: false,
          dish: ticket.trueDish,
          finish: null,
        };
        eventType = "confirmed";
      } else if (ticket.status === "cooking" && tick >= (ticket.finish ?? Infinity)) {
        if (ticket.trueDish !== ticket.dish) {
          changed = {
            ...ticket,
            status: "rework",
            finish: tick + ticket.cook,
            score: ticket.score - 70,
          };
          eventType = "wrong";
          next = {
            ...next,
            mistakes: next.mistakes + 1,
            combo: 0,
            score: Math.max(0, next.score - 70),
          };
        } else {
          changed = { ...ticket, status: "ready", finish: null, station: null };
          eventType = "ready";
        }
      } else if (ticket.status === "rework" && tick >= (ticket.finish ?? Infinity)) {
        changed = {
          ...ticket,
          status: "ready",
          dish: ticket.trueDish,
          finish: null,
          station: null,
        };
        eventType = "ready";
      } else if (ticket.status === "delivering" && tick >= (ticket.finish ?? Infinity)) {
        const onTime = rushPatience(ticket, tick) > 0;
        const combo = onTime ? next.combo + 1 : 0;
        const earned = onTime
          ? (ticket.urgent ? 210 : 160) + Math.min(combo, 8) * 15
          : LATE_DELIVERY_POINTS;
        changed = {
          ...ticket,
          status: "served",
          finish: null,
          onTime,
          station: null,
          deliveredAt: tick,
          score: ticket.score + earned,
        };
        next = {
          ...next,
          combo,
          bestCombo: Math.max(next.bestCombo, combo),
          score: next.score + earned,
        };
        eventType = "served";
        detail = { points: earned, combo, onTime };
      }
      /* Settle every unfinished order at closing; no plate survives the shift. */
      if (tick === RUSH_DURATION && !["served", "lost"].includes(changed.status)) {
        changed = { ...changed, status: "lost", finish: null, station: null };
        eventType = "lost";
        next = { ...next, combo: 0 };
      }
      if (changed !== ticket) {
        const update = event(next, ticket.id, eventType ?? "ready", tick, {
          ...detail,
          station:
            eventType === "wrong" || eventType === "ready"
              ? (ticket.station ?? undefined)
              : undefined,
        });
        next = {
          ...next,
          ...update,
          tickets: next.tickets.map((current) => (current.id === ticket.id ? changed : current)),
        };
      }
    }
    return next;
  }

  const target = state.tickets.find((ticket) => ticket.id === action.id);
  if (
    !target ||
    target.arrival > state.tick ||
    target.status === "lost" ||
    target.status === "served"
  )
    return state;

  if (action.type === "intake" && target.status === "incoming") {
    return updateTicket(state, target.id, { status: "queued" }, "intake");
  }
  if (
    action.type === "confirm" &&
    (target.status === "incoming" || target.status === "queued") &&
    (target.suspicious || target.needsConfirm)
  ) {
    if (state.tickets.some((ticket) => ticket.status === "confirming")) return state;
    return updateTicket(
      state,
      target.id,
      { status: "confirming", finish: state.tick + CONFIRM_TICKS },
      "confirm",
    );
  }
  if (action.type === "cook" && target.status === "queued") {
    if (action.station !== 0 && action.station !== 1) return state;
    const occupied = state.tickets.filter(
      (ticket) => ticket.status === "cooking" || ticket.status === "rework",
    ).length;
    if (occupied >= COOKING_STATIONS) return state;
    if (
      state.tickets.some(
        (ticket) =>
          (ticket.status === "cooking" || ticket.status === "rework") &&
          ticket.station === action.station,
      )
    )
      return state;
    return updateTicket(
      state,
      target.id,
      {
        status: "cooking",
        finish: state.tick + target.cook,
        station: action.station,
      },
      "cook",
      { station: action.station },
    );
  }
  if (action.type === "serve" && target.status === "ready") {
    if (state.tickets.some((ticket) => ticket.status === "delivering")) return state;
    return updateTicket(
      state,
      target.id,
      { status: "delivering", finish: state.tick + DELIVERY_TICKS, station: null },
      "serve",
    );
  }
  return state;
}

/**
 * The stage compresses the 60-second round into the stage-3 table input:
 * two ticks are one "wait" unit, and long dishes use the `cook=3` column.
 */
export function rushPriorityValue(
  priority: readonly number[] | null | undefined,
  ticket: RushTicket,
  tick: number,
): number {
  if (!priority) return 0;
  const wait = Math.min(30, Math.max(0, Math.floor((tick - ticket.arrival) / 2)));
  const cook = ticket.cook >= 50 ? 3 : 1;
  return priorityValue(priority, ticket.urgent, wait, cook);
}

function freeStation(next: RushState): 0 | 1 | undefined {
  return ([0, 1] as const).find(
    (slot) =>
      !next.tickets.some(
        (ticket) =>
          (ticket.status === "cooking" || ticket.status === "rework") && ticket.station === slot,
      ),
  );
}

function highestPriority(next: RushState, priority: readonly number[] | null): RushTicket | null {
  const queued = next.tickets
    .filter((ticket) => ticket.status === "queued")
    .sort(
      (a, b) =>
        rushPriorityValue(priority, b, next.tick) - rushPriorityValue(priority, a, next.tick) ||
        a.arrival - b.arrival ||
        a.id - b.id,
    );
  return queued[0] ?? null;
}

/**
 * Applies one tick's automatic decisions. The caller still advances the
 * clock; capacity, confirmation and runner limits remain in advanceRush.
 */
export function automateRush(
  state: RushState,
  automation: RushAutomation,
  priority: readonly number[] | null = null,
): RushState {
  let next = state;

  if (automation.intake === "auto") {
    for (const ticket of state.tickets) {
      if (next.tickets.some((item) => item.status === "confirming")) break;
      if (ticket.status === "incoming" && ticket.arrival + AI_INTAKE_READ_TICKS <= next.tick) {
        next = advanceRush(next, {
          type: ticket.needsConfirm ? "confirm" : "intake",
          id: ticket.id,
        });
      }
    }
  }

  if (automation.kitchen === "priority") {
    while (
      next.tickets.filter((ticket) => ticket.status === "cooking" || ticket.status === "rework")
        .length < COOKING_STATIONS
    ) {
      const station = freeStation(next);
      const ticket = highestPriority(next, priority);
      if (station === undefined || ticket === null) break;
      next = advanceRush(next, { type: "cook", id: ticket.id, station });
    }
  }

  if (automation.delivery === "auto") {
    const ready = next.tickets
      .filter((ticket) => ticket.status === "ready")
      .sort((a, b) => rushDeadline(a) - rushDeadline(b) || a.id - b.id)[0];
    if (ready) next = advanceRush(next, { type: "serve", id: ready.id });
  }

  return next;
}

export function rushReport(state: RushState): RushReport {
  const delivered = state.tickets.filter((ticket) => ticket.status === "served");
  const onTime = delivered.filter((ticket) => ticket.onTime).length;
  return {
    delivered: delivered.length,
    onTime,
    late: delivered.length - onTime,
    lost: state.tickets.filter((ticket) => ticket.status === "lost").length,
    mistakes: state.mistakes,
    bestCombo: state.bestCombo,
    score: state.score,
    terminal: state.tick >= RUSH_DURATION,
    total: state.tickets.length,
  };
}

/** The original one-call automation used by previews and tests. */
export function autoRushStep(state: RushState): RushState {
  const automated = automateRush(state, {
    intake: "auto",
    kitchen: "priority",
    delivery: "auto",
  });
  return advanceRush(automated, { type: "step" });
}
