export type Focus = "intake" | "kitchen" | "delivery";

export const DISHES = ["鸡腿饭", "蛋炒饭", "牛肉面"] as const;
export const NOTES = ["不要香菜", "少辣", "加蛋", "无备注"] as const;
export const TABLES = ["1", "2", "3", "4", "5", "6", "7", "8"] as const;

export type Ticket = {
  item: string;
  note: string;
  table: string;
  urgent: boolean;
};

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

  request?: string;
  correct: boolean | null;
  delivered: boolean;
  onTime: boolean;
  wait: number;
  item: string;
  note: string;
  table: string;
  urgent: boolean;

  expected?: Ticket;
};

export type SimulationAction = "arrive" | "held" | "ticket" | "ready" | "cook" | "send";

export type SimulationEvent = {
  tick: number;
  stage: Focus;
  orderId: string;
  action: SimulationAction;
};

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
