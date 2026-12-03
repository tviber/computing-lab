import { priorityValue } from "./priority.ts";
import { MANUAL_PASS_ON_TIME } from "./stages.ts";
import { baselineStoveTable, stoveValue, type StoveChoice } from "./stove.ts";

/** One tick is 100 ms. Mainline shifts run 40 seconds. */
export const RUSH_DURATION = 400;
export const MANUAL_RUSH_DURATION = 400;
export const RUSH_TICK_MS = 100;
export const DELIVERY_TICKS = 8;
const LATE_DELIVERY_POINTS = 60;
export const NORMAL_PATIENCE_TICKS = 340;
export const URGENT_PATIENCE_TICKS = 180;
export type RushTicketStatus =
  "incoming" | "queued" | "cooking" | "ready" | "delivering" | "served" | "lost";
export type RushTicket = {
  id: number;
  orderId: string;
  dish: string;
  trueDish: string;
  request: string;
  arrival: number;
  urgent: boolean;
  cook: number;
  patience: number;
  status: RushTicketStatus;
  finish: number | null;
  station: 0 | 1 | null;
  onTime: boolean;
  deliveredAt: number | null;
  score: number;
  /** Exact observed causes retained independently of the visible event tail. */
  blockedAtArrival: number | null;
  bypassedSlow: boolean;
};
export type RushEvent = {
  eventId: number;
  ticketId: number;
  tick: number;
  type: "arrive" | "cook" | "ready" | "serve" | "served" | "lost" | "reserve";
  points?: number;
  combo?: number;
  station?: 0 | 1;
  urgent?: boolean;
  onTime?: boolean;
};
export type RushState = {
  tick: number;
  nextTicketId: number;
  endless?: boolean;
  /** This round's length in ticks, so manual and automated shifts can differ. */
  duration: number;
  tickets: RushTicket[];
  mistakes: number;
  combo: number;
  bestCombo: number;
  score: number;
  events: RushEvent[];
  eventId: number;
};
export type RushAction =
  { type: "step" } | { type: "cook"; id: number; station: 0 | 1 } | { type: "serve"; id: number };
export type RushOrderSeed = {
  id: string;
  request: string;
  trueDish: string;
  arrival: number;
  urgent: boolean;
  cook?: number;
  patience?: number;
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
  stars: 0 | 1 | 2 | 3;
  urgentOnTime: number;
  urgentTotal: number;
  strategyNotes: string[];
};
function safeNumber(value: number, fallback: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.trunc(value))) : fallback;
}
function rushCookTicks(dish: string): number {
  return dish === "牛肉面" ? 80 : dish === "鸡腿饭" ? 50 : 30;
}
function makeTicket(seed: RushOrderSeed, index: number, duration: number): RushTicket {
  const arrival = safeNumber(seed.arrival, 0, 0, duration - 1);
  return {
    id: index + 1,
    orderId: seed.id,
    dish: seed.trueDish,
    trueDish: seed.trueDish,
    request: seed.request,
    arrival,
    urgent: Boolean(seed.urgent),
    cook: safeNumber(seed.cook ?? rushCookTicks(seed.trueDish), 30, 1, duration),
    patience: safeNumber(
      seed.patience ?? (seed.urgent ? URGENT_PATIENCE_TICKS : NORMAL_PATIENCE_TICKS),
      NORMAL_PATIENCE_TICKS,
      1,
      duration,
    ),
    status: arrival === 0 ? "queued" : "incoming",
    finish: null,
    station: null,
    onTime: false,
    deliveredAt: null,
    score: 0,
    blockedAtArrival: null,
    bypassedSlow: false,
  };
}
export function createRushStateFromOrders(
  seeds: readonly RushOrderSeed[],
  duration: number = RUSH_DURATION,
): RushState {
  const safeDuration = safeNumber(duration, RUSH_DURATION, 1, MANUAL_RUSH_DURATION);
  return {
    tick: 0,
    nextTicketId: seeds.length + 1,
    duration: safeDuration,
    mistakes: 0,
    combo: 0,
    bestCombo: 0,
    score: 0,
    events: [],
    eventId: 0,
    tickets: seeds.map((seed, index) => makeTicket(seed, index, safeDuration)),
  };
}
/** Local challenges can extend the clock without changing mainline duration validation. */
export function createExtendedRushState(duration = Number.MAX_SAFE_INTEGER): RushState {
  return {
    ...createRushStateFromOrders([]),
    duration: safeNumber(duration, Number.MAX_SAFE_INTEGER, 1, Number.MAX_SAFE_INTEGER),
    endless: true,
  };
}

/** Append just one bounded wave; IDs never repeat after completed tickets are pruned. */
export function appendRushOrders(state: RushState, seeds: readonly RushOrderSeed[]): RushState {
  if (!state.endless && state.tick >= state.duration) return state;
  const tickets = seeds.slice(0, 64).map((seed, index) => {
    const ticket = makeTicket(seed, state.nextTicketId + index - 1, state.duration);
    return {
      ...ticket,
      status: ticket.arrival <= state.tick ? ("queued" as const) : ("incoming" as const),
    };
  });
  return {
    ...state,
    nextTicketId: state.nextTicketId + tickets.length,
    tickets: [...state.tickets, ...tickets],
  };
}

/** Call only after challenge statistics have consumed newly completed tickets. */
export function trimRushHistory(state: RushState): RushState {
  const completed = state.tickets.filter((ticket) => ["served", "lost"].includes(ticket.status));
  const keep = new Set(completed.slice(-32).map((ticket) => ticket.id));
  return {
    ...state,
    tickets: state.tickets.filter(
      (ticket) => !["served", "lost"].includes(ticket.status) || keep.has(ticket.id),
    ),
    events: state.events.slice(-100),
  };
}
/** A calm opening, one telegraphed double-noodle decision, then a small final wave. */
function manualRushSeeds(): RushOrderSeed[] {
  const waves: Array<[number, string, boolean]> = [
    [0, "蛋炒饭", false],
    [80, "鸡腿饭", false],
    [160, "蛋炒饭", false],
    [200, "牛肉面", false],
    [210, "牛肉面", false],
    [225, "蛋炒饭", true],
    [320, "鸡腿饭", false],
    [345, "蛋炒饭", true],
  ];
  return waves.map(([arrival, trueDish, urgent], index) => ({
    id: `M${String(index + 1).padStart(2, "0")}`,
    arrival,
    trueDish,
    urgent,
    request: `${index + 1}号桌${trueDish}${urgent ? "，加急！" : "，正常做。"}`,
  }));
}
export function createRushState(duration: number = MANUAL_RUSH_DURATION): RushState {
  return createRushStateFromOrders(manualRushSeeds(), duration);
}
export function rushPhase(
  tick: number,
  duration: number = RUSH_DURATION,
): "warmup" | "peak" | "sprint" | "close" {
  const warmupEnd = Math.round(duration * 0.25);
  const peakEnd = Math.round(duration * 0.75);
  return tick < warmupEnd
    ? "warmup"
    : tick < peakEnd
      ? "peak"
      : tick < duration
        ? "sprint"
        : "close";
}
export function rushDeadline(ticket: RushTicket): number {
  return ticket.arrival + ticket.patience;
}
export function rushPatience(ticket: RushTicket, tick: number): number {
  return Math.max(0, Math.min(1, 1 - (tick - ticket.arrival) / ticket.patience));
}
export function rushSecondsLeft(ticket: RushTicket, tick: number): number {
  return Math.max(0, (rushDeadline(ticket) - tick) / 10);
}
export function rushActionableTickets(state: RushState): RushTicket[] {
  return state.tickets
    .filter((ticket) => ticket.status === "ready" || ticket.status === "queued")
    .sort(
      (a, b) =>
        Number(b.status === "ready") - Number(a.status === "ready") ||
        rushDeadline(a) - rushDeadline(b),
    );
}
function emit(
  state: RushState,
  ticket: RushTicket,
  type: RushEvent["type"],
  detail: Partial<RushEvent> = {},
): RushState {
  const eventId = state.eventId + 1;
  return {
    ...state,
    eventId,
    events: [
      ...state.events,
      {
        eventId,
        ticketId: ticket.id,
        tick: state.tick,
        type,
        urgent: ticket.urgent,
        station: ticket.station ?? undefined,
        ...detail,
      },
    ].slice(-100),
  };
}
function replace(state: RushState, ticket: RushTicket): RushState {
  return {
    ...state,
    tickets: state.tickets.map((item) => (item.id === ticket.id ? ticket : item)),
  };
}
export function advanceRush(state: RushState, action: RushAction): RushState {
  if (state.tick >= state.duration) return state;
  if (action.type === "step") {
    const tick = state.tick + 1;
    let next = { ...state, tick };
    for (const original of state.tickets) {
      let ticket = original;
      if (ticket.status === "incoming" && ticket.arrival <= tick) {
        const slowStoves = state.tickets.filter(
          (item) => item.status === "cooking" && item.cook >= 75,
        );
        ticket = {
          ...ticket,
          status: "queued",
          blockedAtArrival: ticket.urgent && slowStoves.length === 2 ? tick : null,
        };
        next = emit(next, ticket, "arrive");
      }
      if (ticket.status === "queued" && tick >= rushDeadline(ticket)) {
        ticket = { ...ticket, status: "lost" };
        next = { ...next, combo: 0 };
        next = emit(next, ticket, "lost");
      } else if (ticket.status === "cooking" && tick >= (ticket.finish ?? Infinity)) {
        next = emit(next, ticket, "ready");
        ticket = { ...ticket, status: "ready", finish: null, station: null };
      } else if (ticket.status === "delivering" && tick >= (ticket.finish ?? Infinity)) {
        const onTime = tick < rushDeadline(ticket);
        const combo = onTime ? next.combo + 1 : 0;
        const earned = onTime
          ? (ticket.urgent ? 210 : 160) + Math.min(combo, 8) * 15
          : LATE_DELIVERY_POINTS;
        ticket = {
          ...ticket,
          status: "served",
          finish: null,
          onTime,
          deliveredAt: tick,
          score: earned,
        };
        next = {
          ...next,
          combo,
          bestCombo: Math.max(next.bestCombo, combo),
          score: next.score + earned,
        };
        next = emit(next, ticket, "served", { points: earned, combo, onTime });
      }
      if (
        !state.endless &&
        tick === state.duration &&
        ticket.status !== "served" &&
        ticket.status !== "lost"
      ) {
        ticket = { ...ticket, status: "lost", finish: null, station: null };
        next = emit({ ...next, combo: 0 }, ticket, "lost");
      }
      if (ticket !== original) next = replace(next, ticket);
    }
    return next;
  }
  const target = state.tickets.find((ticket) => ticket.id === action.id);
  if (!target || target.arrival > state.tick) return state;
  if (action.type === "cook" && target.status === "queued") {
    if (action.station !== 0 && action.station !== 1) return state;
    if (
      state.tickets.some(
        (ticket) => ticket.status === "cooking" && ticket.station === action.station,
      )
    )
      return state;
    const bypassedSlow =
      target.urgent &&
      state.tickets.some(
        (ticket) =>
          ticket.status === "queued" && ticket.cook >= 75 && ticket.arrival < target.arrival,
      );
    const ticket: RushTicket = {
      ...target,
      status: "cooking",
      station: action.station,
      finish: state.tick + target.cook,
      bypassedSlow,
    };
    return emit(replace(state, ticket), ticket, "cook");
  }
  if (action.type === "serve" && target.status === "ready") {
    if (state.tickets.some((ticket) => ticket.status === "delivering")) return state;
    const ticket: RushTicket = {
      ...target,
      status: "delivering",
      finish: state.tick + DELIVERY_TICKS,
    };
    return emit(replace(state, ticket), ticket, "serve");
  }
  return state;
}
/** Map real elapsed time to a 0-30 patience progress: 0 just arrived, 30 due.
 *  The priority table still uses short/long cook buckets (1/3), not seconds. */
export function rushPriorityValue(
  priority: readonly number[] | null | undefined,
  ticket: RushTicket,
  tick: number,
): number {
  if (!priority) return 0;
  const progress = (tick - ticket.arrival) / Math.max(1, ticket.patience);
  const wait = Math.min(30, Math.max(0, Math.floor(progress * 30)));
  return priorityValue(priority, ticket.urgent, wait, ticket.cook >= 50 ? 3 : 1);
}
export function automateRush(
  state: RushState,
  automation: RushAutomation,
  priority: readonly number[] | null = null,
  assignment: readonly StoveChoice[] | null = null,
): RushState {
  let next = state;
  if (automation.kitchen === "priority") {
    const queued = next.tickets
      .filter((ticket) => ticket.status === "queued")
      .sort(
        (a, b) =>
          rushPriorityValue(priority, b, next.tick) - rushPriorityValue(priority, a, next.tick) ||
          a.arrival - b.arrival ||
          a.id - b.id,
      );
    const table = assignment ?? baselineStoveTable();
    // A waiting slow ticket never prevents inspecting a later urgent fast ticket.
    for (const ticket of queued) {
      const aFree = !next.tickets.some((item) => item.status === "cooking" && item.station === 0);
      const bFree = !next.tickets.some((item) => item.status === "cooking" && item.station === 1);
      if (!aFree && !bFree) break;
      const choice = stoveValue(
        table,
        ticket.urgent,
        ticket.cook <= 35 ? 3 : ticket.cook <= 50 ? 5 : 8,
        aFree,
        bFree,
      );
      if (choice === "wait") {
        if (
          bFree &&
          ticket.cook >= 75 &&
          !next.events.some((item) => item.type === "reserve" && item.ticketId === ticket.id)
        ) {
          next = emit(next, ticket, "reserve", { station: 1 });
        }
        continue;
      }
      next = advanceRush(next, { type: "cook", id: ticket.id, station: choice === "A" ? 0 : 1 });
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
  const urgent = state.tickets.filter((ticket) => ticket.urgent);
  const urgentOnTime = urgent.filter((ticket) => ticket.onTime).length;
  const lost = state.tickets.filter((ticket) => ticket.status === "lost").length;
  const terminal = state.tick >= state.duration;
  const saved = urgent.filter((ticket) => ticket.bypassedSlow && ticket.onTime).length;
  const blocked = urgent.filter((ticket) => ticket.blockedAtArrival !== null && !ticket.onTime);
  const strategyNotes: string[] = [];
  if (saved > 0) strategyNotes.push(`你让加急单先下锅，躲过了 ${saved} 次慢菜堵灶。`);
  for (const ticket of blocked)
    strategyNotes.push(
      `第 ${(ticket.blockedAtArrival! / 10).toFixed(1)} 秒，两口灶都被牛肉面占着，${ticket.orderId} 加急单没赶上。`,
    );
  const readyLate = delivered.filter(
    (ticket) => !ticket.onTime && ticket.blockedAtArrival === null,
  );
  if (readyLate.length > 0)
    strategyNotes.push(`${readyLate.length} 盘菜送晚了。跑堂一次只能端一盘，先送快等不及的那桌。`);
  if (strategyNotes.length === 0)
    strategyNotes.push(
      onTime > 0
        ? `这轮准时送到 ${onTime} 单。下一波来之前，先想好把哪口灶留给快菜和加急单。`
        : "客人来了会出票。先点小票和灶，出锅后先送最等不起的那桌。",
    );
  const stars: RushReport["stars"] =
    !terminal || onTime < MANUAL_PASS_ON_TIME
      ? 0
      : lost > 0
        ? 1
        : urgentOnTime === urgent.length && state.bestCombo >= 8 && saved > 0
          ? 3
          : 2;
  return {
    delivered: delivered.length,
    onTime,
    late: delivered.length - onTime,
    lost,
    mistakes: state.mistakes,
    bestCombo: state.bestCombo,
    score: state.score,
    terminal,
    total: state.tickets.length,
    stars,
    urgentOnTime,
    urgentTotal: urgent.length,
    strategyNotes,
  };
}
