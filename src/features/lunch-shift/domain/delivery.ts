/** A dispatch decision at the pass. Both time fields are measured in seconds. */
export type DeliveryOrder = {
  id: string;
  urgent: boolean;
  time_left: number;
  table_dist: number;
};

export type DeliveryChoice = string | null;
export type DeliveryPairChoice = string[];

type DeliveryCase = { id: string; title: string; readyOrders: DeliveryOrder[] };

export const DELIVERY_STARTER_CODE = `def pick_delivery(ready_orders):
    # 默认按出锅顺序送。试试找仍来得及送、截止最早的一单。
    for order in ready_orders:
        return order["id"]
    return None
`;

export const DELIVERY_PAIR_STARTER_CODE = `def pick_delivery_pair(ready_orders):
    # 先挑第一站，再用一次循环找能顺路送到的第二盘。
    # 只找到一盘时返回 [订单号]，没有可送的单就返回 []。
    return []
`;

// Convert the fixtures' tenths of a second before route arithmetic to avoid
// classifying a stop at exactly its deadline as early due to rounding.
const beats = (seconds: number) => Math.round(seconds * 10);
const seconds = (beats: number) => beats / 10;
const PAIR_MAX_GAP = 10;

function compareDeadline(left: DeliveryOrder, right: DeliveryOrder): number {
  return (
    beats(left.time_left) - beats(right.time_left) ||
    Number(right.urgent) - Number(left.urgent) ||
    beats(left.table_dist) - beats(right.table_dist)
  );
}

function bestOrder(
  orders: readonly DeliveryOrder[],
  eligible: (order: DeliveryOrder) => boolean,
): DeliveryOrder | null {
  let best: DeliveryOrder | null = null;
  for (const order of orders) {
    if (eligible(order) && (best === null || compareDeadline(order, best) < 0)) best = order;
  }
  return best;
}

function firstStop(orders: readonly DeliveryOrder[]) {
  return bestOrder(orders, (order) => beats(order.table_dist) < beats(order.time_left));
}

export function pickDelivery(orders: readonly DeliveryOrder[]): DeliveryChoice {
  return firstStop(orders)?.id ?? null;
}

export function pickDeliveryPair(orders: readonly DeliveryOrder[]): DeliveryPairChoice {
  const first = firstStop(orders);
  if (!first) return [];
  const start = beats(first.table_dist);
  const second = bestOrder(orders, (order) => {
    const gap = Math.abs(beats(order.table_dist) - start);
    return order.id !== first.id && gap <= PAIR_MAX_GAP && start + gap < beats(order.time_left);
  });
  return second ? [first.id, second.id] : [first.id];
}

function order(id: string, time_left: number, table_dist: number, urgent = false): DeliveryOrder {
  return { id, urgent, time_left, table_dist };
}

export const DELIVERY_CASES: DeliveryCase[] = [
  {
    id: "pileup",
    title: "三盘同时出锅",
    readyOrders: [order("A", 20, 1), order("B", 1.5, 0.8, true), order("C", 6, 1.4)],
  },
  {
    id: "ordinary-first",
    title: "普通单快到截止",
    readyOrders: [order("A", 4, 0.4, true), order("B", 3, 0.6), order("C", 1.8, 0.9)],
  },
  {
    id: "no-time",
    title: "救不了的加急单",
    readyOrders: [order("A", 4, 0.7), order("B", 1, 1.3, true), order("C", 1.5, 1.5)],
  },
  {
    id: "tie-urgent",
    title: "同一截止时间",
    readyOrders: [order("A", 3, 0.6), order("B", 4, 0.8), order("C", 3, 1.2, true)],
  },
  {
    id: "tie-near",
    title: "一样急就先送近桌",
    readyOrders: [order("A", 3, 1.3, true), order("B", 3, 0.7, true), order("C", 3, 0.7, true)],
  },
  {
    id: "tie-order",
    title: "条件一样就保持出锅顺序",
    readyOrders: [order("A", 3, 1), order("B", 3, 1), order("C", 6, 0.8)],
  },
  {
    id: "all-late",
    title: "每桌都来不及了",
    readyOrders: [order("A", 1, 1), order("B", 1.2, 1.4, true)],
  },
  { id: "empty", title: "出餐口空着", readyOrders: [] },
];

export const DELIVERY_PAIR_CASES: DeliveryCase[] = [
  DELIVERY_CASES[0]!,
  {
    id: "detour",
    title: "先去急单，回头这一桌赶不上",
    readyOrders: [order("A", 2.4, 0.8), order("B", 2, 1.6, true), order("C", 5, 2)],
  },
  {
    id: "adjacent",
    title: "正好相差一秒",
    readyOrders: [order("A", 2, 0.6, true), order("B", 3, 1.6), order("C", 2.7, 1.7)],
  },
  {
    id: "anchor",
    title: "隔得远也要先救最急单",
    readyOrders: [order("A", 1.1, 0.5), order("B", 6, 1.8), order("C", 5, 2.1)],
  },
  {
    id: "second-tie",
    title: "两桌都顺路，先照顾更急的一桌",
    readyOrders: [order("A", 1.5, 0.8), order("B", 4, 1.1), order("C", 4, 1.3, true)],
  },
  { id: "only-one", title: "出餐口只剩一盘", readyOrders: [order("A", 4, 1)] },
  DELIVERY_CASES[6]!,
  DELIVERY_CASES[7]!,
];

export function checkDeliveryTable(raw: unknown): {
  table: DeliveryChoice[] | null;
  error?: string;
} {
  if (!Array.isArray(raw) || raw.length !== DELIVERY_CASES.length)
    return { table: null, error: "单盘规则的结果不完整，请重新运行。" };

  const table: DeliveryChoice[] = [];
  for (const [index, { title, readyOrders }] of DELIVERY_CASES.entries()) {
    const picked: unknown = raw[index];
    if (
      picked !== null &&
      (typeof picked !== "string" || !readyOrders.some((row) => row.id === picked))
    )
      return { table: null, error: `「${title}」请返回待送订单的 id 或 None。` };
    table.push(picked);
  }
  return { table };
}

export function checkDeliveryPairTable(raw: unknown): {
  table: DeliveryPairChoice[] | null;
  error?: string;
} {
  if (!Array.isArray(raw) || raw.length !== DELIVERY_PAIR_CASES.length)
    return { table: null, error: "双盘规则的结果不完整，请重新运行。" };

  const table: DeliveryPairChoice[] = [];
  for (const [index, { title, readyOrders }] of DELIVERY_PAIR_CASES.entries()) {
    const picked: unknown = raw[index];
    if (!Array.isArray(picked) || picked.length > 2)
      return { table: null, error: `「${title}」请返回含零到两个订单号的列表。` };
    const stops: DeliveryPairChoice = [];
    for (const id of picked as unknown[]) {
      if (typeof id !== "string" || stops.includes(id) || !readyOrders.some((row) => row.id === id))
        return { table: null, error: `「${title}」订单号必须来自待送列表，每单只能出现一次。` };
      stops.push(id);
    }
    table.push(stops);
  }
  return { table };
}

export function evaluateDelivery(table: DeliveryChoice[], pairTable: DeliveryPairChoice[] | null) {
  const rows = DELIVERY_CASES.map(({ id, title, readyOrders }, index) => {
    const picked = table[index];
    const answer = pickDelivery(readyOrders);
    return { id, title, picked, answer, passed: picked === answer };
  });
  const pairRows = pairTable
    ? DELIVERY_PAIR_CASES.map(({ id, title, readyOrders }, index) => {
        const picked = pairTable[index];
        const answer = pickDeliveryPair(readyOrders);
        const passed =
          picked?.length === answer.length && answer.every((id, stop) => id === picked[stop]);
        return { id, title, picked, answer, passed };
      })
    : [];
  const score = rows.filter((row) => row.passed).length;
  const total = rows.length;
  const pairScore = pairTable ? pairRows.filter((row) => row.passed).length : null;
  const pairTotal = DELIVERY_PAIR_CASES.length;
  return {
    score,
    total,
    passed: score === total,
    rows,
    pairScore,
    pairTotal,
    pairPassed: pairScore === pairTotal,
    pairRows,
  };
}

export type DeliveryStop = { id: string; at: number; onTime: boolean };

/** Walk the chosen trip, then return to the pass. A late stop still costs time. */
export function deliveryTrip(readyOrders: readonly DeliveryOrder[], ids: readonly string[]) {
  let at = 0;
  let position = 0;
  const stops: DeliveryStop[] = [];
  for (const id of ids) {
    const row = readyOrders.find((order) => order.id === id);
    if (!row) continue;
    const next = beats(row.table_dist);
    at += Math.abs(next - position);
    position = next;
    stops.push({ id, at: seconds(at), onTime: at < beats(row.time_left) });
  }
  const returnAt = at + position;
  const expires = readyOrders
    .filter((row) => !ids.includes(row.id) && beats(row.time_left) <= returnAt)
    .map(({ id }) => id);
  return { stops, returnAt: seconds(returnAt), expires };
}
