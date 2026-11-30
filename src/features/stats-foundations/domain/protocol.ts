export type LinearRegressionDraft = {
  slope: number;
  intercept: number;
  showSquares: boolean;
  answer: number | null;
};

export type ConditionalProbDraft = {
  pRain: string;
  pRainGivenForecast: string;
  pForecastGivenRain: string;
  answer: number | null;
};

export type LikelihoodDraft = {
  p: number;
  viewMode: "likelihood" | "nll";
  answer: number | null;
};

export type SigmoidBridgeDraft = {
  w: number;
  b: number;
  curveMode: "linear" | "sigmoid";
};

export type StatsFoundationsDraft =
  LinearRegressionDraft | ConditionalProbDraft | LikelihoodDraft | SigmoidBridgeDraft;

/**
 * Structured measurements behind a stage verdict. The judge already computes
 * these; exposing them keeps KC evidence from having to parse `detail` text.
 */
export type StatsFoundationsMetrics = {
  /** Stage 1: mean squared error of the fitted line. */
  mse?: number;
  /** Stage 1–3: whether the concept question was the remaining blocker. */
  questionOk?: boolean;
  /** Stage 2: entered percentages, `null` when the field was empty. */
  pRain?: number | null;
  pRainGivenForecast?: number | null;
  pForecastGivenRain?: number | null;
  /** Stage 3: the coin probability the student settled on. */
  p?: number;
  /** Stage 4: which curve the student used, and how it scored. */
  curveMode?: string;
  accuracy?: number;
  logLoss?: number;
};

export type StatsFoundationsTestSummary = {
  stage: number;
  passed: boolean;
  detail: string;
  metrics?: StatsFoundationsMetrics;
};

export type StatsFoundationsJudgeResult = {
  passed: boolean;
  stageIndex: number;
  nextStage: number | null;
  passedStages: number[];
  summary: StatsFoundationsTestSummary;
  feedback: string;
};
