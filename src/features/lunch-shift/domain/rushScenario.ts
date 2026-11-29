import { DISHES } from "./contracts.ts";
import {
  advanceRush,
  automateRush,
  createRushStateFromOrders,
  manualRushSeeds,
  RUSH_DURATION,
  rushCookTicks,
  rushReport,
  type RushOrderSeed,
  type RushReport,
  type RushState,
} from "./rushGame.ts";
import type { StoveChoice } from "./stove.ts";

/** Stage 2/3 repeats the exact scheduling dilemmas the player just experienced. */
export function practiceRushSeeds(): RushOrderSeed[] {
  return manualRushSeeds().map((seed, index) => ({
    ...seed,
    id: `P${String(index + 1).padStart(2, "0")}`,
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
/** The final service packs 12 arrivals into 33.5 seconds: stove reservation, then urgent queue priority. */
export function finalRushSeeds(
  orders: readonly { id: string; request: string }[],
): RushOrderSeed[] {
  const arrivals = [0, 15, 80, 95, 160, 175, 80, 200, 270, 290, 332, 335];
  return orders.map((order, index) => {
    const trueDish = dishIn(order.request);
    const urgent = requestIsUrgent(order.request);
    return {
      ...order,
      trueDish,
      urgent,
      arrival: arrivals[index] ?? Math.min(500, index * 30),
      // Slow urgent dishes have enough time to cook, but little room to wait.
      patience: urgent ? rushCookTicks(trueDish) + 35 : 230,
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
