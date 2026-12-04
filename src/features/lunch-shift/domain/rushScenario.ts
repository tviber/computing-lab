import { DISHES } from "./contracts.ts";
import {
  createRushStateFromOrders,
  DELIVERY_TICKS,
  NORMAL_PATIENCE_TICKS,
  RUSH_DURATION,
  rushDeadline,
  rushPriorityValue,
  rushReport,
  URGENT_PATIENCE_TICKS,
  type RushEvent,
  type RushOrderSeed,
  type RushReport,
  type RushState,
  type RushTicket,
} from "./rushGame.ts";
import { baselineStoveTable, stoveValue, type StoveChoice } from "./stove.ts";

const LATE_DELIVERY_POINTS = 60;

export function practiceRushSeeds(): RushOrderSeed[] {
  const waves: Array<[number, string, boolean]> = [
    [0, "蛋炒饭", false],
    [60, "鸡腿饭", false],
    [100, "蛋炒饭", false],
    [140, "蛋炒饭", false],
    [170, "蛋炒饭", false],
    [214, "牛肉面", false],
    [214, "牛肉面", false],
    [216, "蛋炒饭", true],
    [222, "蛋炒饭", true],
    [228, "牛肉面", true],
  ];
  return waves.map(([arrival, trueDish, urgent], index) => ({
    id: `P${String(index + 1).padStart(2, "0")}`,
    arrival,
    trueDish,
    urgent,
    request: `${index + 1}号桌${trueDish}${urgent ? "，加急！" : "，正常做。"}`,
  }));
}
function dishIn(request: string): string {
  return (
    DISHES.find((dish) => request.includes(dish)) ??
    (request.includes("炒饭") ? "蛋炒饭" : request.includes("面") ? "牛肉面" : "鸡腿饭")
  );
}
function requestIsUrgent(request: string): boolean {
  if (/不赶时间|不用加急|不着急|不要催|慢慢来|慢慢做|正常做/.test(request)) return false;
  return /加急|赶时间|急着|急单|快一点/.test(request);
}

export function finalRushSeeds(
  orders: readonly { id: string; request: string }[],
): RushOrderSeed[] {
  const arrivals = [20, 28, 34, 42, 44, 50, 188, 192, 196, 206];
  return orders.map((order, index) => {
    const trueDish = dishIn(order.request);
    const urgent = requestIsUrgent(order.request);
    return {
      ...order,
      trueDish,
      urgent,
      arrival: arrivals[index] ?? Math.min(700, index * 60),
      patience: urgent ? URGENT_PATIENCE_TICKS : NORMAL_PATIENCE_TICKS,
    };
  });
}

export function simulateRush(
  seeds: readonly RushOrderSeed[],
  assignment: readonly StoveChoice[] | null = null,
  priority: readonly number[] | null = null,
): { state: RushState; report: RushReport } {
  const state = createRushStateFromOrders(seeds);
  const tickets = state.tickets;
  const events: RushEvent[] = [];
  const table = assignment ?? baselineStoveTable();
  const reservedTicketIds = new Set<number>();
  const queuedScratch: RushTicket[] = [];
  const prioScratch = new Map<number, number>();

  let station0Busy = false;
  let station1Busy = false;
  let delivering = false;
  let slowCookingCount = 0;

  const pushEvent = (
    ticket: RushTicket,
    type: RushEvent["type"],
    tick: number,
    detail?: Partial<RushEvent>,
  ) => {
    state.eventId += 1;
    events.push({
      eventId: state.eventId,
      ticketId: ticket.id,
      tick,
      type,
      urgent: ticket.urgent,
      station: ticket.station ?? undefined,
      ...detail,
    });
  };

  for (let t = 0; t < RUSH_DURATION; t += 1) {
    // 1. Automate kitchen ("priority")
    if (!station0Busy || !station1Busy) {
      queuedScratch.length = 0;
      for (let i = 0; i < tickets.length; i += 1) {
        if (tickets[i].status === "queued") queuedScratch.push(tickets[i]);
      }
      if (queuedScratch.length > 1) {
        if (priority) {
          prioScratch.clear();
          for (let i = 0; i < queuedScratch.length; i += 1) {
            const tk = queuedScratch[i];
            prioScratch.set(tk.id, rushPriorityValue(priority, tk, t));
          }
          queuedScratch.sort(
            (a, b) =>
              prioScratch.get(b.id)! - prioScratch.get(a.id)! ||
              a.arrival - b.arrival ||
              a.id - b.id,
          );
        } else {
          queuedScratch.sort((a, b) => a.arrival - b.arrival || a.id - b.id);
        }
      }

      for (let i = 0; i < queuedScratch.length; i += 1) {
        const aFree = !station0Busy;
        const bFree = !station1Busy;
        if (!aFree && !bFree) break;
        const ticket = queuedScratch[i];
        const choice = stoveValue(
          table,
          ticket.urgent,
          ticket.cook <= 35 ? 3 : ticket.cook <= 50 ? 5 : 8,
          aFree,
          bFree,
        );
        if (choice === "wait") {
          if (bFree && ticket.cook >= 75 && !reservedTicketIds.has(ticket.id)) {
            reservedTicketIds.add(ticket.id);
            pushEvent(ticket, "reserve", t, { station: 1 });
          }
          continue;
        }
        const station: 0 | 1 = choice === "A" ? 0 : 1;
        if (ticket.arrival <= t && ticket.status === "queued") {
          let bypassedSlow = false;
          if (ticket.urgent) {
            for (let j = 0; j < tickets.length; j += 1) {
              const other = tickets[j];
              if (other.status === "queued" && other.cook >= 75 && other.arrival < ticket.arrival) {
                bypassedSlow = true;
                break;
              }
            }
          }
          ticket.status = "cooking";
          ticket.station = station;
          ticket.finish = t + ticket.cook;
          ticket.bypassedSlow = bypassedSlow;
          if (station === 0) station0Busy = true;
          else station1Busy = true;
          if (ticket.cook >= 75) slowCookingCount += 1;
          pushEvent(ticket, "cook", t);
        }
      }
    }

    // 2. Automate delivery ("auto")
    if (!delivering) {
      let bestReady: RushTicket | null = null;
      let bestDeadline = Infinity;
      for (let i = 0; i < tickets.length; i += 1) {
        const tk = tickets[i];
        if (tk.status !== "ready") continue;
        const dl = rushDeadline(tk);
        if (!bestReady || dl < bestDeadline || (dl === bestDeadline && tk.id < bestReady.id)) {
          bestReady = tk;
          bestDeadline = dl;
        }
      }
      if (bestReady && bestReady.arrival <= t) {
        bestReady.status = "delivering";
        bestReady.finish = t + DELIVERY_TICKS;
        delivering = true;
        pushEvent(bestReady, "serve", t);
      }
    }

    // 3. Advance step (tick = t + 1)
    const tick = t + 1;
    state.tick = tick;
    // Snapshot slowCookingCount at start of step to match original `state.tickets.filter(...)`
    const slowStovesAtStepStart = slowCookingCount;

    for (let i = 0; i < tickets.length; i += 1) {
      const ticket = tickets[i];
      if (ticket.status === "incoming" && ticket.arrival <= tick) {
        ticket.status = "queued";
        ticket.blockedAtArrival = ticket.urgent && slowStovesAtStepStart === 2 ? tick : null;
        pushEvent(ticket, "arrive", tick);
      }
      if (ticket.status === "queued" && tick >= rushDeadline(ticket)) {
        ticket.status = "lost";
        state.combo = 0;
        pushEvent(ticket, "lost", tick);
      } else if (ticket.status === "cooking" && tick >= (ticket.finish ?? Infinity)) {
        pushEvent(ticket, "ready", tick);
        if (ticket.station === 0) station0Busy = false;
        else if (ticket.station === 1) station1Busy = false;
        if (ticket.cook >= 75) slowCookingCount -= 1;
        ticket.status = "ready";
        ticket.finish = null;
        ticket.station = null;
      } else if (ticket.status === "delivering" && tick >= (ticket.finish ?? Infinity)) {
        const onTime = tick < rushDeadline(ticket);
        const combo = onTime ? state.combo + 1 : 0;
        const earned = onTime
          ? (ticket.urgent ? 210 : 160) + Math.min(combo, 8) * 15
          : LATE_DELIVERY_POINTS;
        ticket.status = "served";
        ticket.finish = null;
        ticket.onTime = onTime;
        ticket.deliveredAt = tick;
        ticket.score = earned;
        delivering = false;
        state.combo = combo;
        if (combo > state.bestCombo) state.bestCombo = combo;
        state.score += earned;
        pushEvent(ticket, "served", tick, { points: earned, combo, onTime });
      }
      if (
        !state.endless &&
        tick === state.duration &&
        ticket.status !== "served" &&
        ticket.status !== "lost"
      ) {
        if (ticket.status === "cooking") {
          if (ticket.station === 0) station0Busy = false;
          else if (ticket.station === 1) station1Busy = false;
          if (ticket.cook >= 75) slowCookingCount -= 1;
        } else if (ticket.status === "delivering") {
          delivering = false;
        }
        ticket.status = "lost";
        ticket.finish = null;
        ticket.station = null;
        state.combo = 0;
        pushEvent(ticket, "lost", tick);
      }
    }
  }

  state.events = events.length > 100 ? events.slice(-100) : events;
  return { state, report: rushReport(state) };
}
