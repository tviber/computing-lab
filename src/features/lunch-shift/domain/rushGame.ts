import { DISHES } from "./contracts";

/** One step is 100 ms. The rush is a 60-second, three-act round. */
export const RUSH_DURATION = 600;
export const WARMUP_END = 150;
export const PEAK_END = 440;
export const COOKING_STATIONS = 2;
export const RUSH_TICK_MS = 100;
export const CONFIRM_TICKS = 12;
export const DELIVERY_TICKS = 8;
export const LATE_DELIVERY_POINTS = 60;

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
export type RushTicket = {
  id: number;
  dish: string;
  request: string;
  arrival: number;
  urgent: boolean;
  cook: number;
  suspicious: boolean;
  trueDish: string;
  status: RushTicketStatus;
  finish: number | null;
  station: 0 | 1 | null;
  onTime: boolean;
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

const generatedDish = (id: number) => DISHES[(id * 7 + Math.floor(id / 3)) % DISHES.length]!;
const menuHint = (dish: string) =>
  ({ 鸡腿饭: "一份鸡腿饭", 蛋炒饭: "一份蛋炒饭", 牛肉面: "一碗牛肉面" })[dish] ?? dish;

function makeTicket(id: number, arrival: number, urgent: boolean, suspicious = false): RushTicket {
  const trueDish = generatedDish(id);
  const deceptive = suspicious && id !== 12;
  const dish = deceptive ? DISHES[(DISHES.indexOf(trueDish) + 1) % DISHES.length]! : trueDish;
  return {
    id,
    dish,
    trueDish,
    arrival,
    urgent,
    suspicious,
    request: suspicious
      ? `呃…可能是${menuHint(dish)}，也可能是另一道？`
      : `${urgent ? "加急！" : "老板，"}${menuHint(trueDish)}${urgent ? "！" : "，谢谢。"}`,
    cook: trueDish === "牛肉面" ? 66 : trueDish === "鸡腿饭" ? 49 : 36,
    status: "incoming",
    finish: null,
    station: null,
    onTime: false,
    score: 0,
  };
}

export function createRushState(): RushState {
  const arrivals: Array<[number, boolean, boolean?]> = [
    [0, false],
    [38, true],
    [82, false],
    [124, false],
    [160, true],
    [168, false],
    [188, true, true],
    [214, false],
    [228, false],
    [246, true],
    [264, false],
    [280, true, true],
    [300, false],
    [316, true],
    [334, false],
    [350, true],
    [368, false, true],
    [386, true],
    [410, false],
    [432, true],
  ];
  return {
    tick: 0,
    mistakes: 0,
    combo: 0,
    bestCombo: 0,
    score: 0,
    events: [{ eventId: 1, ticketId: 1, tick: 0, type: "arrive" }],
    eventId: 1,
    tickets: arrivals.map(([arrival, urgent, suspicious], index) =>
      makeTicket(index + 1, arrival, urgent, suspicious),
    ),
  };
}

export function rushPhase(tick: number): "warmup" | "peak" | "sprint" | "close" {
  if (tick < WARMUP_END) return "warmup";
  if (tick < PEAK_END) return "peak";
  if (tick < RUSH_DURATION) return "sprint";
  return "close";
}

export function rushPatience(ticket: RushTicket, tick: number): number {
  const budget = rushDeadline(ticket) - ticket.arrival;
  return Math.max(0, Math.min(1, 1 - (tick - ticket.arrival) / budget));
}

export function rushDeadline(ticket: RushTicket): number {
  return ticket.arrival + (ticket.urgent ? 108 : 166);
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
    ].slice(-24),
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
      // Complete a delivery due exactly at closing before settling every other
      // unfinished order. No live station or ready plate survives the round.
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
    target.suspicious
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
        dish: target.suspicious ? target.dish : target.trueDish,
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

/** A deterministic queue policy that balances deadlines and long station times. */
export function autoRushStep(state: RushState): RushState {
  let next = state;
  for (const ticket of next.tickets) {
    if (ticket.status === "incoming" && ticket.arrival <= next.tick) {
      next = advanceRush(next, { type: ticket.suspicious ? "confirm" : "intake", id: ticket.id });
    }
  }
  for (let index = 0; index < COOKING_STATIONS; index++) {
    if (
      next.tickets.filter((ticket) => ticket.status === "cooking" || ticket.status === "rework")
        .length >= COOKING_STATIONS
    )
      break;
    const cook = next.tickets
      .filter((ticket) => ticket.status === "queued")
      .filter((ticket) => rushDeadline(ticket) - next.tick > ticket.cook + DELIVERY_TICKS)
      .sort((a, b) => {
        return rushDeadline(a) + a.cook * 0.4 - rushDeadline(b) - b.cook * 0.4;
      })[0];
    if (cook) {
      const station = ([0, 1] as const).find(
        (slot) =>
          !next.tickets.some(
            (ticket) =>
              (ticket.status === "cooking" || ticket.status === "rework") &&
              ticket.station === slot,
          ),
      );
      if (station !== undefined) next = advanceRush(next, { type: "cook", id: cook.id, station });
    }
  }
  const serve = next.tickets
    .filter((ticket) => ticket.status === "ready")
    .sort((a, b) => rushDeadline(a) - rushDeadline(b))[0];
  if (serve) next = advanceRush(next, { type: "serve", id: serve.id });
  return advanceRush(next, { type: "step" });
}
