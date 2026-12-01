/** Discrete queue-probe fixtures for the priority and compensation reference exercises.
 * Continuous service uses rushScenario.ts and dinnerScenario.ts.
 */

import type { Scenario, Ticket } from "./contracts.ts";

const TICKS_PER_ROUND = 30;
const DELIVERY_TICKS = 2;

export type FixtureOrder = {
  request: string;
  expected: Ticket;
  cookTicks: number;
  arrivalTick: number;
};

export function buildScenario(prefix: string, fixtures: FixtureOrder[]): Scenario {
  return {
    id: `${prefix}-v1`,
    totalTicks: TICKS_PER_ROUND,
    deliveryTicks: DELIVERY_TICKS,
    orders: fixtures.map((item, index) => ({
      id: `${prefix}${String(index + 1).padStart(2, "0")}`,
      request: item.request,
      arrivalTick: item.arrivalTick,
      cookTicks: item.cookTicks,
      expected: { ...item.expected },
    })),
  };
}

/**
 * Stage 3 修排队 — tickets already correct; only queueing is graded.
 * Ladder (engine.test.ts locks this): FIFO 8/12, urgent-first 11/12
 * (Q07 starves), both scoring styles — additive urgent+1 / wait≥T+1 and
 * overwrite urgent→1 / wait≥T→2 — reach 12/12 for every T in 8..16.
 */
const QUEUE_FIXTURES: FixtureOrder[] = [
  {
    request: "6号桌蛋炒饭，不要香菜，不赶时间。",
    expected: { item: "蛋炒饭", note: "不要香菜", table: "6", urgent: false },
    cookTicks: 3,
    arrivalTick: 2,
  },
  {
    request: "2号桌鸡腿饭，不要香菜，赶时间。",
    expected: { item: "鸡腿饭", note: "不要香菜", table: "2", urgent: true },
    cookTicks: 1,
    arrivalTick: 4,
  },
  {
    request: "4号桌牛肉面，少辣，正常做就好。",
    expected: { item: "牛肉面", note: "少辣", table: "4", urgent: false },
    cookTicks: 3,
    arrivalTick: 4,
  },
  {
    request: "1号桌牛肉面，加蛋，急着走。",
    expected: { item: "牛肉面", note: "加蛋", table: "1", urgent: true },
    cookTicks: 3,
    arrivalTick: 4,
  },
  {
    request: "7号桌牛肉面，少辣，不急着吃。",
    expected: { item: "牛肉面", note: "少辣", table: "7", urgent: false },
    cookTicks: 3,
    arrivalTick: 4,
  },
  {
    request: "3号桌鸡腿饭，不要香菜，慢慢来。",
    expected: { item: "鸡腿饭", note: "不要香菜", table: "3", urgent: false },
    cookTicks: 1,
    arrivalTick: 1,
  },
  {
    request: "5号桌蛋炒饭，加蛋，平常速度。",
    expected: { item: "蛋炒饭", note: "加蛋", table: "5", urgent: false },
    cookTicks: 1,
    arrivalTick: 5,
  },
  {
    request: "6号桌鸡腿饭，加蛋，这单加急。",
    expected: { item: "鸡腿饭", note: "加蛋", table: "6", urgent: true },
    cookTicks: 1,
    arrivalTick: 5,
  },
  {
    request: "2号桌蛋炒饭，不要香菜，我要加急。",
    expected: { item: "蛋炒饭", note: "不要香菜", table: "2", urgent: true },
    cookTicks: 1,
    arrivalTick: 7,
  },
  {
    request: "8号桌牛肉面，少辣，赶时间。",
    expected: { item: "牛肉面", note: "少辣", table: "8", urgent: true },
    cookTicks: 3,
    arrivalTick: 11,
  },
  {
    request: "1号桌蛋炒饭，无备注，不赶时间。",
    expected: { item: "蛋炒饭", note: "无备注", table: "1", urgent: false },
    cookTicks: 3,
    arrivalTick: 16,
  },
  {
    request: "4号桌鸡腿饭，不要香菜，急着要。",
    expected: { item: "鸡腿饭", note: "不要香菜", table: "4", urgent: true },
    cookTicks: 1,
    arrivalTick: 18,
  },
];

export const QUEUE_SCENARIO = buildScenario("Q", QUEUE_FIXTURES);

/**
 * Optional 晚高峰 set for fast finishers — denser arrivals, same rules.
 * Practiced locally, never recorded.
 */
const RUSH_FIXTURES: FixtureOrder[] = [
  {
    request: "1号桌鸡腿饭，不要香菜，赶时间。",
    expected: { item: "鸡腿饭", note: "不要香菜", table: "1", urgent: true },
    cookTicks: 1,
    arrivalTick: 1,
  },
  {
    request: "3号桌牛肉面，少辣，正常做。",
    expected: { item: "牛肉面", note: "少辣", table: "3", urgent: false },
    cookTicks: 3,
    arrivalTick: 1,
  },
  {
    request: "2号桌蛋炒饭，加蛋，急着走。",
    expected: { item: "蛋炒饭", note: "加蛋", table: "2", urgent: true },
    cookTicks: 1,
    arrivalTick: 2,
  },
  {
    request: "5号桌鸡腿饭，不要香菜，不赶时间。",
    expected: { item: "鸡腿饭", note: "不要香菜", table: "5", urgent: false },
    cookTicks: 1,
    arrivalTick: 2,
  },
  {
    request: "4号桌牛肉面，少辣，付费加急。",
    expected: { item: "牛肉面", note: "少辣", table: "4", urgent: true },
    cookTicks: 3,
    arrivalTick: 3,
  },
  {
    request: "6号桌蛋炒饭，无备注，走加急通道。",
    expected: { item: "蛋炒饭", note: "无备注", table: "6", urgent: true },
    cookTicks: 1,
    arrivalTick: 4,
  },
  {
    request: "8号桌鸡腿饭，加蛋，慢慢来。",
    expected: { item: "鸡腿饭", note: "加蛋", table: "8", urgent: false },
    cookTicks: 3,
    arrivalTick: 4,
  },
  {
    request: "7号桌牛肉面，不要香菜，我赶时间。",
    expected: { item: "牛肉面", note: "不要香菜", table: "7", urgent: true },
    cookTicks: 3,
    arrivalTick: 5,
  },
  {
    request: "1号桌蛋炒饭，少辣，不急着吃。",
    expected: { item: "蛋炒饭", note: "少辣", table: "1", urgent: false },
    cookTicks: 1,
    arrivalTick: 6,
  },
  {
    request: "3号桌鸡腿饭，不要香菜，急着要。",
    expected: { item: "鸡腿饭", note: "不要香菜", table: "3", urgent: true },
    cookTicks: 1,
    arrivalTick: 7,
  },
  {
    request: "2号桌牛肉面，加蛋，正常速度。",
    expected: { item: "牛肉面", note: "加蛋", table: "2", urgent: false },
    cookTicks: 3,
    arrivalTick: 8,
  },
  {
    request: "4号桌蛋炒饭，不要香菜，赶时间。",
    expected: { item: "蛋炒饭", note: "不要香菜", table: "4", urgent: true },
    cookTicks: 1,
    arrivalTick: 10,
  },
  {
    request: "6号桌鸡腿饭，少辣，不用急。",
    expected: { item: "鸡腿饭", note: "少辣", table: "6", urgent: false },
    cookTicks: 1,
    arrivalTick: 11,
  },
  {
    request: "5号桌牛肉面，加蛋，加急送来。",
    expected: { item: "牛肉面", note: "加蛋", table: "5", urgent: true },
    cookTicks: 3,
    arrivalTick: 12,
  },
  {
    request: "8号桌蛋炒饭，不要香菜，我急着开会。",
    expected: { item: "蛋炒饭", note: "不要香菜", table: "8", urgent: true },
    cookTicks: 1,
    arrivalTick: 13,
  },
  {
    request: "7号桌鸡腿饭，无备注，平常做。",
    expected: { item: "鸡腿饭", note: "无备注", table: "7", urgent: false },
    cookTicks: 1,
    arrivalTick: 15,
  },
  {
    request: "3号桌牛肉面，少辣，赶时间。",
    expected: { item: "牛肉面", note: "少辣", table: "3", urgent: true },
    cookTicks: 3,
    arrivalTick: 16,
  },
  {
    request: "1号桌鸡腿饭，加蛋，不赶时间。",
    expected: { item: "鸡腿饭", note: "加蛋", table: "1", urgent: false },
    cookTicks: 1,
    arrivalTick: 17,
  },
  {
    request: "4号桌蛋炒饭，不要香菜，这单付费加快。",
    expected: { item: "蛋炒饭", note: "不要香菜", table: "4", urgent: true },
    cookTicks: 1,
    arrivalTick: 19,
  },
  {
    request: "2号桌牛肉面，少辣，正常来。",
    expected: { item: "牛肉面", note: "少辣", table: "2", urgent: false },
    cookTicks: 3,
    arrivalTick: 21,
  },
];

export const RUSH_SCENARIO = buildScenario("R", RUSH_FIXTURES);

/** Sandbox tweaks unlocked after a practice run — free, never recorded. */
