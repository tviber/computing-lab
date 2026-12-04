import type { CompensateOrderRow } from "./protocol.ts";
import { rushDeadline, type RushState } from "./rushGame.ts";
import { RUSH_SCENARIO } from "./scenarios.ts";
import { simulate } from "./simulator.ts";

const COMPENSATE_OVERTIMES = 31;
const COMPENSATE_PRICES = 31;
export const COMPENSATE_TABLE_SIZE = 2 * COMPENSATE_OVERTIMES * 2 * COMPENSATE_PRICES;

export function compensateIndex(
  urgent: boolean,
  overtime: number,
  delivered: boolean,
  price: number,
): number {
  const ot = Math.max(0, Math.min(COMPENSATE_OVERTIMES - 1, Math.trunc(overtime)));
  const p = Math.max(0, Math.min(COMPENSATE_PRICES - 1, Math.trunc(price)));
  return (
    (urgent ? COMPENSATE_OVERTIMES * 2 * COMPENSATE_PRICES : 0) +
    ot * 2 * COMPENSATE_PRICES +
    (delivered ? COMPENSATE_PRICES : 0) +
    p
  );
}

export function checkCompensateTable(raw: unknown): {
  table: number[] | null;
  errors: string[];
} {
  if (raw === null || raw === undefined) {
    return {
      table: null,
      errors: ["先跑一次 compensate。它要给每种情况选补偿方式。"],
    };
  }
  if (!Array.isArray(raw) || raw.length !== COMPENSATE_TABLE_SIZE) {
    return {
      table: null,
      errors: [
        `compensate 没有把所有情况算完。它要覆盖“加急/普通 × 超时 0～30 拍 × 送到/没送到 × 原价 0～30 元”，一共 ${COMPENSATE_TABLE_SIZE} 种情况。`,
      ],
    };
  }
  const errors: string[] = [];
  const table = raw.map((value, index) => {
    if (value === 0 || value === 1 || value === 2) return value;
    errors.push(
      `compensate 处理第 ${index + 1} 种情况时返回了 ${String(value)}。这里只能返回 0、1 或 2，分别是不补、送小食、退款。`,
    );
    return 0;
  });
  return { table: errors.length ? null : table, errors };
}

function overtimeOf(wait: number, urgent: boolean): number {
  return Math.max(0, wait - (urgent ? 9 : 18) + 1);
}

export const MENU_PRICES: Record<string, number> = {
  蛋炒饭: 12,
  鸡腿饭: 16,
  牛肉面: 22,
};

const FALLBACK_PRICE = 16;

export const COMPENSATE_CHOICES = ["不补偿", "送小食", "退款"] as const;
export const COMPENSATE_SNACK_COST = 2;

export function compensateCost(delivered: boolean, price: number, choice: number): number {
  if (choice === 1) return COMPENSATE_SNACK_COST;
  if (choice === 2) return delivered ? Math.ceil(price / 2) : price;
  return 0;
}

export type CompensateTier = "mild" | "bad" | "worst" | "lost";

export const REVIEW_RISK_TIERS: { key: CompensateTier; label: string }[] = [
  { key: "mild", label: "送到了，超时 1～3 拍" },
  { key: "bad", label: "送到了，超时 4～8 拍" },
  { key: "worst", label: "送到了，超时 9 拍以上" },
  { key: "lost", label: "没送到" },
];

export const REVIEW_RISK: Record<
  CompensateTier,
  { normal: readonly [number, number, number]; urgent: readonly [number, number, number] }
> = {
  mild: { normal: [25, 8, 3], urgent: [40, 12, 5] },
  bad: { normal: [50, 20, 6], urgent: [65, 32, 10] },
  worst: { normal: [70, 45, 12], urgent: [85, 58, 15] },
  lost: { normal: [85, 60, 22], urgent: [95, 78, 32] },
};

export const COMPENSATE_PASS_REVIEWS = 400;
export const COMPENSATE_PASS_SPEND = 70;

function tierOf(overtime: number, delivered: boolean): CompensateTier {
  if (!delivered) return "lost";
  if (overtime <= 3) return "mild";
  if (overtime <= 8) return "bad";
  return "worst";
}

export function reviewRisk(
  urgent: boolean,
  overtime: number,
  delivered: boolean,
  choice: number,
): number {
  const row = REVIEW_RISK[tierOf(overtime, delivered)][urgent ? "urgent" : "normal"];
  return row[choice] ?? row[0];
}

export type CompensateLateOrder = {
  id: string;
  urgent: boolean;
  delivered: boolean;
  overtime: number;
  price: number;
};

let cachedLate: CompensateLateOrder[] | null = null;

export function compensateLateOrders(): CompensateLateOrder[] {
  if (cachedLate === null) {
    const run = simulate(RUSH_SCENARIO, { priority: null }).result;
    cachedLate = run.orders
      .filter((order) => !order.onTime)
      .map((order) => {
        const urgent = order.expected?.urgent === true;
        return {
          id: order.id,
          urgent,
          delivered: order.delivered,
          overtime: overtimeOf(order.wait, urgent),
          price: MENU_PRICES[order.expected?.item ?? ""] ?? FALLBACK_PRICE,
        };
      });
  }
  return cachedLate;
}

export function compensateLateOrdersFromRush(state: RushState): CompensateLateOrder[] {
  return state.tickets.flatMap((ticket) => {
    const delivered = ticket.status === "served";
    if (delivered && ticket.onTime) return [];
    if (!delivered && ticket.status !== "lost") return [];
    const deadline = rushDeadline(ticket);
    const overtime = delivered
      ? Math.min(30, Math.max(0, (ticket.deliveredAt ?? deadline) - deadline))
      : 0;
    return [
      {
        id: ticket.orderId,
        urgent: ticket.urgent,
        delivered,
        overtime,
        price: MENU_PRICES[ticket.trueDish] ?? FALLBACK_PRICE,
      },
    ];
  });
}

export type CompensateBill = {
  orders: CompensateOrderRow[];

  badReviewPoints: number;
  spend: number;
};

export function evaluateCompensation(
  orders: readonly CompensateLateOrder[],
  table: readonly number[],
): CompensateBill {
  const rows: CompensateOrderRow[] = [];
  let badReviewPoints = 0;
  let spend = 0;
  for (const order of orders) {
    const choice =
      table[compensateIndex(order.urgent, order.overtime, order.delivered, order.price)] ?? 0;
    const risk = reviewRisk(order.urgent, order.overtime, order.delivered, choice);
    const cost = compensateCost(order.delivered, order.price, choice);
    rows.push({ ...order, choice, risk, cost });
    badReviewPoints += risk;
    spend += cost;
  }
  return { orders: rows, badReviewPoints, spend };
}

export function bestCompensation(
  orders: readonly CompensateLateOrder[],
  maxSpend = COMPENSATE_PASS_SPEND,
): { badReviewPoints: number; spend: number } {
  const groups = new Map<string, { u: boolean; o: number; d: boolean; p: number; n: number }>();
  for (const order of orders) {
    const key = `${order.urgent}|${order.overtime}|${order.delivered}|${order.price}`;
    const group = groups.get(key) ?? {
      u: order.urgent,
      o: order.overtime,
      d: order.delivered,
      p: order.price,
      n: 0,
    };
    group.n++;
    groups.set(key, group);
  }
  const items = [...groups.values()];
  const maxCost = items.reduce(
    (sum, g) => sum + g.n * Math.max(...[0, 1, 2].map((c) => compensateCost(g.d, g.p, c))),
    0,
  );
  let dp = new Array<number>(maxCost + 1).fill(Infinity);
  dp[0] = 0;
  for (const g of items) {
    const next = new Array<number>(maxCost + 1).fill(Infinity);
    for (let spend = 0; spend <= maxCost; spend++) {
      if (dp[spend] === Infinity) continue;
      for (const choice of [0, 1, 2] as const) {
        const total = spend + compensateCost(g.d, g.p, choice) * g.n;
        const points = dp[spend] + reviewRisk(g.u, g.o, g.d, choice) * g.n;
        if (points < next[total]) next[total] = points;
      }
    }
    dp = next;
  }
  let best = { badReviewPoints: Infinity, spend: 0 };
  for (let spend = 0; spend <= Math.min(maxSpend, maxCost); spend++) {
    if (dp[spend] < best.badReviewPoints) best = { badReviewPoints: dp[spend], spend };
  }
  return best;
}
