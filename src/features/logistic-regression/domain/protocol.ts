import type { ClassificationMetrics } from "./logisticRegression.ts";

/**
 * One draft per stage. Stages 1 and 4 store the short messages the student
 * writes; stage 2 stores slider values; stage 3 stores training knobs; the
 * optional derivative game stores the picked formula cards.
 */
export type HackDraft = {
  variants: Record<string, string>;
};

export type WeightsDraft = {
  weights: Record<string, number>;
  bias: number;
  selectedMsgId: string;
};

export type TrainDraft = {
  eta: number;
  epochs: number;
  inspectEpoch: number;
  showBgd: boolean;
};

export type RedTeamDraft = {
  spam: string;
  ham: string;
};

export type DerivationDraft = {
  /** Which label the "统一写法" switch is showing. Purely illustrative. */
  yCase: 0 | 1;
  likelihood: string | null;
  log: string | null;
  negate: string | null;
  eye: string | null;
  sigmoid: string | null;
  zj: string | null;
  /** The student clicked the cancellation button. */
  cancelled: boolean;
};

export type TrainingSettings = Pick<TrainDraft, "eta" | "epochs">;

export type LogisticRegressionDraft =
  HackDraft | WeightsDraft | TrainDraft | RedTeamDraft | DerivationDraft;

export type LogisticRegressionPartSummary = {
  id: string;
  label: string;
  ok: boolean;
  detail: string | null;
};

export type LogisticRegressionTestSummary = {
  parts: LogisticRegressionPartSummary[];
  metrics?: ClassificationMetrics & {
    trainLoss?: number;
    baselineAcc?: number;
  };
  detail: string;
  error?: string | null;
};

export type LogisticRegressionJudgeResult = {
  passed: boolean;
  score: number;
  total: number;
  testSummary: LogisticRegressionTestSummary;
  submissionId: string;
  currentStage: number;
  passedStages: number[];
  trainedSettings?: TrainingSettings;
};

export type LogisticRegressionRunSummaries = {
  s1: LogisticRegressionTestSummary | null;
  s2: LogisticRegressionTestSummary | null;
  s3: LogisticRegressionTestSummary | null;
  s4: LogisticRegressionTestSummary | null;
  s5: LogisticRegressionTestSummary | null;
};

export type LogisticRegressionProjectExtras = {
  runSummaries: LogisticRegressionRunSummaries;
  trainedSettings?: TrainingSettings;
};

export type LogisticRegressionProjectPayload = {
  currentStage: number;
  passedStages: number[];
  drafts?: Record<string, LogisticRegressionDraft>;
  draftRevisions?: Record<string, number>;
} & LogisticRegressionProjectExtras;
