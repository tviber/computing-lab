import { DISHES } from "./contracts.ts";
import {
  advanceRush,
  automateRush,
  createRushStateFromOrders,
  NORMAL_PATIENCE_TICKS,
  RUSH_DURATION,
  rushReport,
  URGENT_PATIENCE_TICKS,
  type RushOrderSeed,
  type RushReport,
  type RushState,
} from "./rushGame.ts";
import type { StoveChoice } from "./stove.ts";

/** Stage 2 uses one 40-second wave: two slow dishes block both stoves under the
 *  baseline, while the reference rule keeps B free for the urgent fried rice. */
export function practiceRushSeeds(): RushOrderSeed[] {
  const waves: Array<[number, string, boolean]> = [
    [0, "蛋炒饭", false],
    [60, "鸡腿饭", false],
    [120, "蛋炒饭", false],
    [180, "蛋炒饭", false],
    [260, "蛋炒饭", false],
    [280, "牛肉面", false],
    [286, "牛肉面", false],
    [300, "蛋炒饭", true],
    [306, "蛋炒饭", true],
    [312, "蛋炒饭", true],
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
/** The final service compresses 10 arrivals into a 40-second dinner peak:
 *  stove reservation, then urgent queue priority, at real dinner pressure. */
export function finalRushSeeds(
  orders: readonly { id: string; request: string }[],
): RushOrderSeed[] {
  const arrivals = [0, 40, 120, 160, 170, 180, 300, 300, 304, 310];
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
/** One clock and one assignment implementation serve the stage, baseline and server judge. */
export function simulateRush(
  seeds: readonly RushOrderSeed[],
  assignment: readonly StoveChoice[] | null = null,
  priority: readonly number[] | null = null,
): { state: RushState; report: RushReport } {
  let state = createRushStateFromOrders(seeds);
  for (let tick = 0; tick < RUSH_DURATION; tick++) {
    state = automateRush(
      state,
      { intake: "auto", kitchen: "priority", delivery: "auto" },
      priority,
      assignment,
    );
    state = advanceRush(state, { type: "step" });
  }
  return { state, report: rushReport(state) };
}
