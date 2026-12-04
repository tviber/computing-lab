import {
  DISHES,
  NOTES,
  TABLES,
  type OrderResult,
  type QueuePick,
  type Scenario,
  type ScenarioOrder,
  type SimulationEvent,
  type SimulationRun,
  type Ticket,
} from "./contracts.ts";
import { priorityValue } from "./priority.ts";

export type SimConfig = {
  priority?: readonly number[] | null;

  tickets?: ReadonlyMap<string, Ticket | null>;

  confirmStalls?: ReadonlySet<string>;
};

type RuntimeOrder = {
  rank: number;
  source: ScenarioOrder;
  ticket: Ticket | null;
  receivedTick: number;
  cookStartTick: number;
  readyTick: number;
  deliveredTick: number;
  stalled: boolean;
};

type CookingSlot = { order: RuntimeOrder; doneTick: number };

const DISH_SET = new Set<string>(DISHES);
const NOTE_SET = new Set<string>(NOTES);
const TABLE_SET = new Set<string>(TABLES);

function maxInt(a: number, b: number): number {
  return a > b ? a : b;
}

function isRecordableTicket(value: unknown): value is Ticket {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const ticket = value as Record<string, unknown>;
  return (
    typeof ticket.item === "string" &&
    DISH_SET.has(ticket.item) &&
    typeof ticket.note === "string" &&
    NOTE_SET.has(ticket.note) &&
    typeof ticket.table === "string" &&
    TABLE_SET.has(ticket.table) &&
    typeof ticket.urgent === "boolean"
  );
}

function sortByRankInPlace(queue: RuntimeOrder[]): void {
  if (queue.length < 2) return;
  queue.sort((a, b) => a.rank - b.rank);
}

export function simulate(
  scenario: Scenario,
  config: SimConfig = {},
  stoves = 1,
  intakePerTick = 1,
): SimulationRun {
  const priority = config.priority ?? null;
  const sortedSources = scenario.orders
    .slice()
    .sort((a, b) => a.arrivalTick - b.arrivalTick || a.id.localeCompare(b.id));
  const runtime = new Array<RuntimeOrder>(sortedSources.length);
  for (let i = 0; i < sortedSources.length; i += 1) {
    runtime[i] = {
      rank: i,
      source: sortedSources[i],
      ticket: null,
      receivedTick: 0,
      cookStartTick: 0,
      readyTick: 0,
      deliveredTick: 0,
      stalled: false,
    };
  }

  const inbox: RuntimeOrder[] = [];
  const kitchen: RuntimeOrder[] = [];
  const ready: RuntimeOrder[] = [];
  let cooking: CookingSlot[] = [];
  const events: SimulationEvent[] = [];
  const picks: QueuePick[] = [];
  let nextArrival = 0;
  let runnerAvailableTick = 0;

  const chooseAndRemove = (
    queue: RuntimeOrder[],
    stage: "kitchen" | "delivery",
    tick: number,
  ): RuntimeOrder => {
    if (queue.length === 1) return queue.pop()!;
    sortByRankInPlace(queue);
    let bestIdx = 0;
    let bestVal = -Infinity;
    const pickCandidates = new Array<QueuePick["candidates"][number]>(queue.length);
    for (let i = 0; i < queue.length; i += 1) {
      const order = queue[i];
      const urgent = order.ticket?.urgent ?? false;
      const waitTicks = maxInt(0, tick - order.source.arrivalTick);
      const cookTicks = order.source.cookTicks;
      const val = priority === null ? null : priorityValue(priority, urgent, waitTicks, cookTicks);
      pickCandidates[i] = {
        id: order.source.id,
        urgent,
        waitTicks,
        cookTicks,
        value: val,
      };
      if (priority !== null) {
        const numericVal = val ?? 0;
        if (i === 0 || numericVal > bestVal) {
          bestVal = numericVal;
          bestIdx = i;
        }
      }
    }
    const chosen = queue[bestIdx];
    picks.push({
      tick,
      stage,
      picked: chosen.source.id,
      candidates: pickCandidates,
    });
    queue.splice(bestIdx, 1);
    return chosen;
  };

  for (let tick = 1; tick <= scenario.totalTicks; tick++) {
    while (nextArrival < runtime.length && runtime[nextArrival].source.arrivalTick <= tick) {
      const order = runtime[nextArrival];
      inbox.push(order);
      events.push({ tick, stage: "intake", orderId: order.source.id, action: "arrive" });
      nextArrival++;
    }

    if (cooking.length > 0) {
      const stillCooking: CookingSlot[] = [];
      for (let i = 0; i < cooking.length; i += 1) {
        const slot = cooking[i];
        if (slot.doneTick <= tick) {
          slot.order.readyTick = tick;
          ready.push(slot.order);
          events.push({ tick, stage: "kitchen", orderId: slot.order.source.id, action: "ready" });
        } else {
          stillCooking.push(slot);
        }
      }
      cooking = stillCooking;
    }

    for (let processed = 0; inbox.length > 0 && processed < intakePerTick; processed++) {
      let minIdx = 0;
      for (let i = 1; i < inbox.length; i += 1) {
        if (inbox[i].rank < inbox[minIdx].rank) minIdx = i;
      }
      const order = inbox[minIdx];
      inbox.splice(minIdx, 1);

      if (config.confirmStalls?.has(order.source.id) && !order.stalled) {
        order.stalled = true;
        inbox.push(order);
        events.push({ tick, stage: "intake", orderId: order.source.id, action: "held" });
        continue;
      }

      const output = config.tickets
        ? (config.tickets.get(order.source.id) ?? null)
        : (order.source.expected ?? null);
      if (isRecordableTicket(output)) order.ticket = output;
      order.receivedTick = tick;
      kitchen.push(order);
      events.push({ tick, stage: "intake", orderId: order.source.id, action: "ticket" });
    }

    while (cooking.length < stoves && kitchen.length > 0) {
      const order = chooseAndRemove(kitchen, "kitchen", tick);
      order.cookStartTick = tick;
      const cookTicks = maxInt(1, order.source.cookTicks);
      cooking.push({ order, doneTick: tick + cookTicks });
      events.push({ tick, stage: "kitchen", orderId: order.source.id, action: "cook" });
    }

    if (ready.length > 0 && tick >= runnerAvailableTick) {
      const order = chooseAndRemove(ready, "delivery", tick);
      order.deliveredTick = tick;
      runnerAvailableTick = tick + maxInt(1, scenario.deliveryTicks);
      events.push({ tick, stage: "delivery", orderId: order.source.id, action: "send" });
    }
  }

  let hasExpected = true;
  const orders = new Array<OrderResult>(runtime.length);
  let deliveredCount = 0;
  let onTimeCount = 0;
  let correctCount = 0;
  for (let i = 0; i < runtime.length; i += 1) {
    const order = runtime[i];
    if (order.source.expected == null) hasExpected = false;
    const delivered = order.deliveredTick !== 0;
    const wait = delivered
      ? maxInt(0, order.deliveredTick - order.source.arrivalTick)
      : maxInt(0, scenario.totalTicks - order.source.arrivalTick + 1);
    const correct =
      order.source.expected != null
        ? order.ticket != null &&
          order.ticket.item === order.source.expected.item &&
          order.ticket.note === order.source.expected.note &&
          order.ticket.table === order.source.expected.table &&
          order.ticket.urgent === order.source.expected.urgent
        : null;
    const urgent = order.source.expected?.urgent ?? false;
    const waitTarget = Math.max(1, scenario.totalTicks * (urgent ? 0.3 : 0.6));
    const onTime = delivered && wait < waitTarget;
    orders[i] = {
      id: order.source.id,
      request: order.source.request,
      correct,
      delivered,
      onTime,
      wait,
      item: order.ticket?.item ?? "",
      note: order.ticket?.note ?? "",
      table: order.ticket?.table ?? "",
      urgent: order.ticket?.urgent ?? false,
      expected: order.source.expected,
    };
    if (delivered) deliveredCount++;
    if (onTime) onTimeCount++;
    if (correct === true) correctCount++;
  }
  return {
    result: {
      correct: hasExpected ? correctCount : 0,
      delivered: deliveredCount,
      onTime: onTimeCount,
      orders,
      events,
      picks,
    },
  };
}
