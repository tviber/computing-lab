/** JSON artefacts shared by the browser stage and authoritative judge. */
import type { LabProjectPayload } from "../../../shared/lab/contracts.ts";
import type { DeliveryChoice, DeliveryPairChoice, evaluateDelivery } from "./delivery.ts";
import type { PrepChoice, evaluatePrep } from "./prep.ts";
import type { RunSummary } from "./contracts.ts";
import type { RushReport } from "./rushGame.ts";
import type { StoveChoice } from "./stove.ts";

export type ManualShiftAction =
  | { at: number; type: "cook"; id: number; station: 0 | 1 }
  | { at: number; type: "serve"; id: number };
export type ManualShiftDraft = { actions: ManualShiftAction[] };
export type StoveDraft = { code: string; assignment: StoveChoice[] | null };
export type QueueDraft = { code: string; priority: number[] | null };
export type FullAutoDraft = {
  assignCode: string;
  assignment: StoveChoice[] | null;
  queueCode: string;
  priority: number[] | null;
};
export type DeliveryDraft = {
  code: string;
  delivery: DeliveryChoice[] | null;
  pairCode: string;
  pair: DeliveryPairChoice[] | null;
};
export type PrepDraft = { code: string; prep: PrepChoice[] | null };
export type LunchDraft =
  ManualShiftDraft | StoveDraft | QueueDraft | FullAutoDraft | DeliveryDraft | PrepDraft;
export type LunchTestSummary =
  | ({ kind: "manual" } & RushReport)
  | {
      kind: "stove";
      report: RushReport;
      baseline: RushReport;
      savedUrgent: number;
      total: number;
    }
  | {
      kind: "queue";
      onTime: number;
      total: number;
      errors?: string[];
      run?: RunSummary;
      probes?: { id: string; title: string; passed: boolean; picked: number; answer: number }[];
    }
  | {
      kind: "final";
      report: RushReport;
      baseline: RushReport;
      served: number;
      total: number;
      orders: { id: string; delivered: boolean; wait?: number; onTime: boolean }[];
    }
  | ({ kind: "delivery" } & ReturnType<typeof evaluateDelivery>)
  | ({ kind: "prep" } & ReturnType<typeof evaluatePrep>);

export type LunchJudgeResult = {
  score: number;
  total: number;
  passed: boolean;
  testSummary: LunchTestSummary;
  submissionId: string;
  currentStage: number;
  passedStages: number[];
  unlockedComponent: null;
  /** Historical wire key; contains deterministic dinner order wording. */
  aiOrders: { id: string; request: string }[] | null;
};
export type LunchProjectExtras = {
  runSummaries: {
    manual: LunchTestSummary | null;
    intake: LunchTestSummary | null;
    queue: LunchTestSummary | null;
    final: LunchTestSummary | null;
    delivery: LunchTestSummary | null;
    prep: LunchTestSummary | null;
  };
  aiOrders: { id: string; request: string }[] | null;
};
export type LunchProjectPayload = LabProjectPayload<LunchDraft> & LunchProjectExtras;

export const LUNCH_SUMMARY_STAGES = {
  1: "manual",
  2: "intake",
  3: "queue",
  4: "final",
  5: "delivery",
  6: "prep",
} satisfies Record<number, keyof LunchProjectExtras["runSummaries"]>;

export function emptyLunchSummaries(): LunchProjectExtras["runSummaries"] {
  return { manual: null, intake: null, queue: null, final: null, delivery: null, prep: null };
}
