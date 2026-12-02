/**
 * Lunch-shift lab contracts — the shared vocabulary between the student
 * page, the draft store and the server judge. The lab is built around
 * student-supplied data (AI-intake confirmation results) and a
 * student-supplied priority function: the old Go-engine score locks
 * (71/74/88) and the block-rule vocabulary no longer apply.
 */

export type Focus = "intake" | "kitchen" | "delivery";

export const DISHES = ["鸡腿饭", "蛋炒饭", "牛肉面"] as const;
export const NOTES = ["不要香菜", "少辣", "加蛋", "无备注"] as const;
export const TABLES = ["1", "2", "3", "4", "5", "6", "7", "8"] as const;

/** One written ticket: what the intake step records from a request. */
export type Ticket = {
  item: string;
  note: string;
  table: string;
  urgent: boolean;
};

/** One order as the queue rules see it at decision time. */
export type Candidate = {
  id: string;
  item: string;
  note: string;
  table: string;
  urgent: boolean;
  request: string;
  arrivalTick: number;
  readyTick: number | null;
  waitTicks: number;
  cookTicks: number;
  deadline: number;
};

export type ScenarioOrder = {
  id: string;
  request: string;
  arrivalTick: number;
  cookTicks: number;
  /** Hidden grading ticket — never included in a public replay. */
  expected?: Ticket;
};

export type Scenario = {
  id: string;
  totalTicks: number;
  deliveryTicks: number;
  orders: ScenarioOrder[];
};

export type OrderResult = {
  id: string;
  /** Customer wording. Stripped from replays shipped with the final grade. */
  request?: string;
  correct: boolean | null;
  delivered: boolean;
  onTime: boolean;
  wait: number;
  item: string;
  note: string;
  table: string;
  urgent: boolean;
  /** Correct ticket for feedback; practice runs only — stripped for final. */
  expected?: Ticket;
};

export type SimulationAction = "arrive" | "held" | "ticket" | "ready" | "cook" | "send";

export type SimulationEvent = {
  tick: number;
  stage: Focus;
  orderId: string;
  action: SimulationAction;
};

/** One queue decision among ≥2 candidates, with each candidate's inputs
 *  and the value the priority table gave it (null when no table ran). */
export type QueuePick = {
  tick: number;
  stage: "kitchen" | "delivery";
  picked: string;
  candidates: {
    id: string;
    urgent: boolean;
    waitTicks: number;
    cookTicks: number;
    value: number | null;
  }[];
};

export type RunSummary = {
  correct: number;
  delivered: number;
  onTime: number;
  orders: OrderResult[];
  events?: SimulationEvent[];
  picks?: QueuePick[];
};

export type SimulationRun = {
  result: RunSummary;
};
