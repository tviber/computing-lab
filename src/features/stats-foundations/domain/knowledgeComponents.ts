import type {
  JudgeView,
  KcCatalog,
  KcEvidence,
  KcStatus,
  StageKnowledgeClaim,
} from "../../../shared/lab/knowledge.ts";
import type { StatsFoundationsMetrics, StatsFoundationsTestSummary } from "./protocol.ts";
import {
  COIN_MLE_OPTIMAL,
  COIN_MLE_TOLERANCE,
  LINEAR_MSE_THRESHOLD,
  SIGMOID_ACCURACY_THRESHOLD,
  SIGMOID_LOGLOSS_THRESHOLD,
  WEATHER_EXPECTED,
} from "./statsMath.ts";

/**
 * Stats foundations KCs.
 *
 * The judge now returns a structured `testSummary.metrics` block (MSE, the
 * three entered percentages, the chosen p, accuracy and log loss), so evidence
 * is read from those numbers rather than parsed back out of `detail` prose.
 * `detail` is still consulted for feedback-only blockers (e.g. the concept
 * question being the one thing left unsolved). KCs that cannot be separated
 * from the stage verdict say so instead of inventing a ratio.
 */

const STATS = "stats-foundations";

type Kc = StageKnowledgeClaim["kcs"][number];

const linearMse: Kc = {
  id: `${STATS}.linear-mse`,
  label: "直线拟合",
  summary: "调整斜率与截距，把残差平方的平均值（MSE）降到目标以内。",
};

const squaredResidual: Kc = {
  id: `${STATS}.squared-residual`,
  label: "残差平方",
  summary: "说出为什么先平方残差再相加，避免正负误差互相抵消。",
};

const marginalRain: Kc = {
  id: `${STATS}.marginal-rain`,
  label: "边缘概率",
  summary: "从 100 天里数出实际下雨的天数，算对 P(真下雨)。",
};

const rainGivenForecast: Kc = {
  id: `${STATS}.rain-given-forecast`,
  label: "预报条件下的雨",
  summary: "把分母缩到预报下雨的日子，算对 P(真下雨|预报下雨)。",
};

const forecastGivenRain: Kc = {
  id: `${STATS}.forecast-given-rain`,
  label: "雨天的预报命中",
  summary: "把分母缩到实际下雨的日子，算对 P(预报下雨|真下雨)。",
};

const conditionalOrder: Kc = {
  id: `${STATS}.conditional-order`,
  label: "条件方向",
  summary: "分清 P(A|B) 与 P(B|A) 的已知条件不同、分母不同，数值不必相等。",
};

const mlePeak: Kc = {
  id: `${STATS}.mle-peak`,
  label: "最大似然估计",
  summary: "找到让 7 正 3 反这串结果出现概率最大的正面概率。",
};

const negLogLikelihood: Kc = {
  id: `${STATS}.neg-log-likelihood`,
  label: "负对数似然",
  summary: "解释取对数把连乘变连加，并让最大化似然等同于最小化负对数似然。",
};

const sigmoidBridge: Kc = {
  id: `${STATS}.sigmoid-bridge`,
  label: "Sigmoid 桥接",
  summary: "把直线打分 z=wx+b 送进 Sigmoid，转成 0 到 1 的条件概率。",
};

const classificationAccuracy: Kc = {
  id: `${STATS}.classification-accuracy`,
  label: "分类准确率",
  summary: "调好分界点，让 0/1 预测在训练点上达到 90% 以上。",
};

const logLossKc: Kc = {
  id: `${STATS}.log-loss`,
  label: "平均对数损失",
  summary: "在准确率达标后继续调陡曲线，把平均对数损失压到 0.35 以下。",
};

export const stages: readonly StageKnowledgeClaim[] = [
  { stageIndex: 1, kcs: [linearMse, squaredResidual] },
  {
    stageIndex: 2,
    kcs: [marginalRain, rainGivenForecast, forecastGivenRain, conditionalOrder],
  },
  { stageIndex: 3, kcs: [mlePeak, negLogLikelihood] },
  { stageIndex: 4, kcs: [sigmoidBridge, classificationAccuracy, logLossKc] },
];

function metricsOf(judgment: JudgeView): StatsFoundationsMetrics {
  const raw = (judgment.testSummary ?? judgment.summary) as StatsFoundationsTestSummary | undefined;
  return raw?.metrics ?? {};
}

function kcEvidence(kc: Kc, status: KcStatus, detail?: string): KcEvidence {
  return { kc: kc.id, label: kc.label, status, ...(detail ? { detail } : {}) };
}

function withinOnePoint(value: number | null | undefined, expected: number): boolean {
  return typeof value === "number" && Math.abs(value - expected) <= 1;
}

function percentEvidence(
  kc: Kc,
  value: number | null | undefined,
  expected: number,
  name: string,
): KcEvidence {
  const ok = withinOnePoint(value, expected);
  const target = Math.round(expected);
  const detail =
    typeof value !== "number"
      ? `${name}未填写`
      : ok
        ? `填写 ${value}%，与 ${target}% 相符`
        : `填写 ${value}%，应约为 ${target}%`;
  return kcEvidence(kc, ok ? "demonstrated" : "missing", detail);
}

/**
 * Evidence comes from the structured `metrics` the judge now reports, plus the
 * question bit that decides whether a stage passed on the model or on the quiz.
 * Older submissions without metrics fall back to the stage verdict.
 */
function evidenceFor(stageIndex: number, judgment: JudgeView): KcEvidence[] {
  const claim = stages.find((entry) => entry.stageIndex === stageIndex);
  if (!claim) return [];
  const metrics = metricsOf(judgment);
  const verdict = judgment.passed;

  if (stageIndex === 1) {
    const mseOk = typeof metrics.mse === "number" && metrics.mse <= LINEAR_MSE_THRESHOLD;
    const questionOk = metrics.questionOk ?? verdict;
    return [
      kcEvidence(
        linearMse,
        mseOk || verdict ? "demonstrated" : "missing",
        typeof metrics.mse === "number"
          ? `MSE=${metrics.mse.toFixed(2)}（要求 ≤${LINEAR_MSE_THRESHOLD}）`
          : verdict
            ? "整关通过"
            : "整关未通过，未记录 MSE",
      ),
      kcEvidence(
        squaredResidual,
        questionOk ? "demonstrated" : "missing",
        questionOk ? "问答正确：平方避免正负抵消" : "小问答还没选对",
      ),
    ];
  }

  if (stageIndex === 2) {
    const questionOk = metrics.questionOk ?? verdict;
    return [
      percentEvidence(marginalRain, metrics.pRain, WEATHER_EXPECTED.pRain, "P(真下雨)"),
      percentEvidence(
        rainGivenForecast,
        metrics.pRainGivenForecast,
        WEATHER_EXPECTED.pRainGivenForecast,
        "P(真下雨|预报下雨)",
      ),
      percentEvidence(
        forecastGivenRain,
        metrics.pForecastGivenRain,
        WEATHER_EXPECTED.pForecastGivenRain,
        "P(预报下雨|真下雨)",
      ),
      kcEvidence(
        conditionalOrder,
        questionOk ? "demonstrated" : "missing",
        questionOk ? "问答正确：条件方向不同，分母也不同" : "条件方向的小问答还没选对",
      ),
    ];
  }

  if (stageIndex === 3) {
    const p = metrics.p;
    const pOk = typeof p === "number" && Math.abs(p - COIN_MLE_OPTIMAL) <= COIN_MLE_TOLERANCE;
    const questionOk = metrics.questionOk ?? verdict;
    return [
      kcEvidence(
        mlePeak,
        pOk || verdict ? "demonstrated" : "missing",
        typeof p === "number"
          ? `p=${p.toFixed(2)}（最优约 ${COIN_MLE_OPTIMAL}）`
          : verdict
            ? "整关通过"
            : "整关未通过，未记录 p",
      ),
      kcEvidence(
        negLogLikelihood,
        questionOk ? "demonstrated" : "missing",
        questionOk ? "问答正确：取对数把连乘变连加" : "负对数似然的小问答还没选对",
      ),
    ];
  }

  const required = Math.round(SIGMOID_ACCURACY_THRESHOLD * 100);
  const accuracy = typeof metrics.accuracy === "number" ? metrics.accuracy : null;
  const logLoss = typeof metrics.logLoss === "number" ? metrics.logLoss : null;
  const accuracyOk = accuracy !== null && accuracy >= SIGMOID_ACCURACY_THRESHOLD;
  const lossOk = logLoss !== null && logLoss <= SIGMOID_LOGLOSS_THRESHOLD;
  const sigmoidMode = metrics.curveMode === undefined ? verdict : metrics.curveMode === "sigmoid";

  return [
    kcEvidence(
      sigmoidBridge,
      sigmoidMode ? "demonstrated" : "missing",
      sigmoidMode ? "已用 Sigmoid 把打分转成条件概率" : "仍在直线模式，先切换到 Sigmoid 曲线",
    ),
    kcEvidence(
      classificationAccuracy,
      accuracyOk || verdict ? "demonstrated" : "missing",
      accuracy === null
        ? verdict
          ? "整关通过"
          : "整关未通过，未记录准确率"
        : `准确率 ${Math.round(accuracy * 100)}%（要求 ≥${required}%）`,
    ),
    kcEvidence(
      logLossKc,
      lossOk || verdict ? "demonstrated" : "missing",
      logLoss === null
        ? verdict
          ? "整关通过"
          : "整关未通过，未记录对数损失"
        : `平均对数损失 ${logLoss.toFixed(3)}（要求 ≤${SIGMOID_LOGLOSS_THRESHOLD}）`,
    ),
  ];
}

export const statsFoundationsKnowledge: KcCatalog = {
  labId: "stats-foundations",
  stages,
  evidenceFor,
};
