import { DISHES } from "./contracts.ts";

export const PREP_CAPACITY = 3;
export const PREP_TTL = 15;
export const PREP_WINDOW = 10;
const PREP_HIT_SECONDS = 2;

export type PrepDish = (typeof DISHES)[number];
export type PrepSlot = { dish: PrepDish; age: number };
export type PrepChoice = PrepDish | null;
export type PrepArrival = { at: number; dish: PrepDish };
export type PrepCase = {
  id: string;
  title: string;
  recentOrders: PrepDish[];
  warmingRack: PrepSlot[];
  arrivals: PrepArrival[];
};

const beef = "牛肉面";
const chicken = "鸡腿饭";
const rice = "蛋炒饭";
const COLD_COOK_SECONDS: Record<PrepDish, number> = { [beef]: 8, [chicken]: 5, [rice]: 3 };

export const PREP_CASES: readonly PrepCase[] = [
  {
    id: "noodle-rush",
    title: "牛肉面热卖",
    recentOrders: [rice, beef, chicken, beef, beef, rice, beef, chicken, beef, beef],
    warmingRack: [],
    arrivals: [{ at: 4, dish: beef }],
  },
  {
    id: "already-stocked",
    title: "最热卖的菜已经备好",
    recentOrders: [beef, beef, chicken, beef, beef, rice, chicken, beef, beef, chicken],
    warmingRack: [{ dish: beef, age: 6 }],
    arrivals: [
      { at: 3, dish: chicken },
      { at: 6, dish: beef },
    ],
  },
  {
    id: "rack-full",
    title: "保温架满了",
    recentOrders: [beef, rice, beef, chicken, chicken],
    warmingRack: [
      { dish: rice, age: 5 },
      { dish: chicken, age: 12 },
      { dish: beef, age: 1 },
    ],
    arrivals: [
      { at: 2, dish: chicken },
      { at: 7, dish: rice },
      { at: 9, dish: beef },
    ],
  },
  {
    id: "too-little-evidence",
    title: "订单太少，先观望",
    recentOrders: [beef, chicken, rice],
    warmingRack: [],
    arrivals: [{ at: 16, dish: beef }],
  },
  {
    id: "expiry-boundary",
    title: "第 15 秒刚好过期",
    recentOrders: [beef, beef, beef, chicken, chicken, rice],
    warmingRack: [
      { dish: beef, age: 15 },
      { dish: chicken, age: 4 },
      { dish: rice, age: 3 },
    ],
    arrivals: [
      { at: 2, dish: beef },
      { at: 4, dish: chicken },
      { at: 5, dish: rice },
    ],
  },
  {
    id: "recent-tie",
    title: "销量相同，看谁最近被点",
    recentOrders: [rice, beef, chicken, beef, chicken],
    warmingRack: [],
    arrivals: [
      { at: 5, dish: chicken },
      { at: 7, dish: beef },
    ],
  },
  {
    id: "no-repeat-uncached",
    title: "值得备的菜都有存货",
    recentOrders: [rice, rice, chicken, rice, beef],
    warmingRack: [{ dish: rice, age: 8 }],
    arrivals: [
      { at: 3, dish: rice },
      { at: 16, dish: chicken },
    ],
  },
  {
    id: "aging-stock",
    title: "存货在客人点单前过期",
    recentOrders: [rice, rice, chicken, rice, beef, chicken],
    warmingRack: [{ dish: rice, age: 14 }],
    arrivals: [
      { at: 1, dish: rice },
      { at: 3, dish: chicken },
    ],
  },
];

export const PREP_STARTER_CODE = `def decide_prep(recent_orders, warming_rack):
    # recent_orders：最近至多 10 单，最新的在末尾
    # warming_rack：每格是 {"dish": 菜名, "age": 已保温秒数}
    # 返回一道菜的菜名，或返回 None 暂停备料
    return None
`;

export function checkPrepTable(raw: unknown): { table: PrepChoice[] | null; error?: string } {
  if (!Array.isArray(raw) || raw.length !== PREP_CASES.length) {
    return { table: null, error: `先跑一次 decide_prep，检查 ${PREP_CASES.length} 个场景。` };
  }
  const table: PrepChoice[] = [];
  for (const [index, value] of raw.entries()) {
    if (value !== null && value !== beef && value !== chicken && value !== rice) {
      return {
        table: null,
        error: `「${PREP_CASES[index]!.title}」只能返回牛肉面、鸡腿饭、蛋炒饭的菜名或 None。`,
      };
    }
    table.push(value);
  }
  return { table };
}

export function prepCounts(recentOrders: readonly PrepDish[]) {
  const counts: Record<PrepDish, number> = { [beef]: 0, [rice]: 0, [chicken]: 0 };
  for (const dish of recentOrders.slice(-PREP_WINDOW)) counts[dish]++;
  return counts;
}

export function expectedPrep(scenario: Pick<PrepCase, "recentOrders" | "warmingRack">): PrepChoice {
  const active = scenario.warmingRack.filter((slot) => slot.age < PREP_TTL);
  if (active.length >= PREP_CAPACITY) return null;
  const stocked = new Set(active.map((slot) => slot.dish));
  const window = scenario.recentOrders.slice(-PREP_WINDOW);
  const counts = prepCounts(window);
  let best: PrepChoice = null;
  let bestCount = 1;
  // Scan newest to oldest. A tie keeps the more recent dish already selected.
  for (const dish of window.reverse()) {
    if (!stocked.has(dish) && counts[dish] > bestCount) {
      best = dish;
      bestCount = counts[dish];
    }
  }
  return best;
}

export type PrepReplayStep = {
  at: number;
  rack: (PrepSlot | null)[];
  expired: PrepDish[];
} & (
  | { kind: "decision"; picked: PrepChoice; outcome: "stocked" | "waiting" | "full" | "duplicate" }
  | { kind: "order"; dish: PrepDish; cook: number; hit: boolean }
);

export function replayPrep(scenario: PrepCase, picked: PrepChoice) {
  const rack: (PrepSlot | null)[] = Array.from(
    { length: PREP_CAPACITY },
    (_, i) => scenario.warmingRack[i] ?? null,
  );
  const expire = (elapsed: number): PrepDish[] => {
    const expired: PrepDish[] = [];
    for (const [index, slot] of rack.entries()) {
      if (!slot) continue;
      const age = slot.age + elapsed;
      if (age >= PREP_TTL) {
        expired.push(slot.dish);
        rack[index] = null;
      } else rack[index] = { dish: slot.dish, age };
    }
    return expired;
  };
  const expired = expire(0);
  let outcome: Extract<PrepReplayStep, { kind: "decision" }>["outcome"] = "waiting";
  if (picked !== null) {
    const empty = rack.indexOf(null);
    if (empty < 0) outcome = "full";
    else if (rack.some((slot) => slot?.dish === picked)) outcome = "duplicate";
    else {
      rack[empty] = { dish: picked, age: 0 };
      outcome = "stocked";
    }
  }
  const steps: PrepReplayStep[] = [
    { kind: "decision", at: 0, rack: [...rack], expired, picked, outcome },
  ];
  let previousAt = 0;
  let seconds = 0;
  let hits = 0;
  let wasted = expired.length;
  for (const { at, dish } of scenario.arrivals) {
    const expired = expire(at - previousAt);
    const slotIndex = rack.findIndex((slot) => slot?.dish === dish);
    const hit = slotIndex !== -1;
    const cook = hit ? PREP_HIT_SECONDS : COLD_COOK_SECONDS[dish];
    if (hit) rack[slotIndex] = null;
    steps.push({ kind: "order", at, rack: [...rack], expired, dish, cook, hit });
    previousAt = at;
    seconds += cook;
    hits += Number(hit);
    wasted += expired.length;
  }
  return { steps, seconds, hits, wasted };
}

export function evaluatePrep(table: readonly PrepChoice[]) {
  let hits = 0;
  let wasted = 0;
  let seconds = 0;
  let baselineSeconds = 0;
  const rows = PREP_CASES.map((scenario, index) => {
    const picked = table[index] ?? null;
    const expected = expectedPrep(scenario);
    const baseline = replayPrep(scenario, null);
    const run = replayPrep(scenario, picked);
    hits += run.hits;
    wasted += run.wasted;
    seconds += run.seconds;
    baselineSeconds += baseline.seconds;
    return {
      id: scenario.id,
      title: scenario.title,
      picked,
      expected,
      passed: picked === expected,
      savedSeconds: baseline.seconds - run.seconds,
      wasted: run.wasted,
    };
  });
  const score = rows.filter((row) => row.passed).length;
  const total = PREP_CASES.length;
  return { score, total, passed: score === total, hits, wasted, seconds, baselineSeconds, rows };
}
