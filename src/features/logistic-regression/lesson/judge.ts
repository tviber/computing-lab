import {
  evaluateChainRuleDraft,
  evaluateLikelihoodDraft,
  evaluateLogLossDraft,
} from "../domain/derivation.ts";
import {
  evaluateManualWeights,
  MAX_SAMPLE_SIZE,
  trainLogisticRegression,
} from "../domain/logisticRegression.ts";
import type {
  LogisticRegressionJudgeResult,
  LogisticRegressionPartSummary,
  LogisticRegressionTestSummary,
  TrainingSettings,
} from "../domain/protocol.ts";
import {
  checkRedTeamHam,
  checkRedTeamSpam,
  createRedTeamClassifier,
  DEFENDER_MESSAGES,
  evaluateHackVariants,
  RED_TEAM_RULES,
} from "../domain/smsDefense.ts";
import {
  getLogisticRegressionStage,
  logisticRegressionStageUnlocked,
  TRAIN_MAX_TRAIN_LOSS,
  TRAIN_MAX_VAL_LOSS,
} from "../domain/stages.ts";
import {
  sanitizeChainRuleDraft,
  sanitizeHackDraft,
  sanitizeLikelihoodDraft,
  sanitizeLogLossDraft,
  sanitizeRedTeamDraft,
  sanitizeTrainDraft,
  sanitizeWeightsDraft,
} from "./state.ts";
import { gateStage, type JudgeProject } from "../../../shared/lab/judging.ts";

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function evaluateLogisticRegressionSubmission(
  project: JudgeProject<unknown>,
  stageIndex: number,
  rawDraft: unknown,
  passedTraining?: TrainingSettings,
) {
  if (!Number.isInteger(stageIndex) || stageIndex < 1 || stageIndex > 7) {
    return { error: "unknown-stage", status: 400 };
  }
  const gated = gateStage(getLogisticRegressionStage(stageIndex), (item) =>
    logisticRegressionStageUnlocked(project.passedStages, item.index),
  );
  if ("error" in gated) return gated;
  const { stage } = gated;

  let score: number;
  let total: number;
  let passed: boolean;
  let testSummary: LogisticRegressionTestSummary;
  let snapshot: unknown;
  let trainedSettings: TrainingSettings | undefined;

  if (stageIndex === 1) {
    const draft = sanitizeHackDraft(rawDraft);
    snapshot = draft;
    const evaluation = evaluateHackVariants(draft.variants);
    score = evaluation.passedCount + (evaluation.duplicates ? 0 : 1);
    total = evaluation.total + 1;
    passed = evaluation.passed;
    const parts: LogisticRegressionPartSummary[] = evaluation.items.map((item) => ({
      id: `variant-${item.id}`,
      label: item.ok ? "已绕过老规则" : "还没通过",
      ok: item.ok,
      detail: item.ok ? `命中营销词：${item.signals.join("、")}` : buildVariantProblem(item),
    }));
    parts.push({
      id: "distinct",
      label: "两条广告内容不同",
      ok: !evaluation.duplicates,
      detail: evaluation.duplicates ? "两条改得一模一样，换一条思路" : "两条各有各的说法",
    });
    testSummary = {
      parts,
      detail: passed
        ? "两条广告都避开了黑名单，也保留了营销词。只检查关键词的规则拦不住改写。"
        : "还有广告被老规则拦住，或缺少营销词。可以换词、拆词，或加入日常用词。",
    };
  } else if (stageIndex === 2) {
    const draft = sanitizeWeightsDraft(rawDraft);
    snapshot = draft;
    const evaluation = evaluateManualWeights(draft.weights, draft.bias, DEFENDER_MESSAGES, 0.5);
    const smsOk = evaluation.correctCount === DEFENDER_MESSAGES.length;
    const priorOk = evaluation.emptyProbability < 0.5;
    score = evaluation.correctCount + (priorOk ? 1 : 0);
    total = DEFENDER_MESSAGES.length + 1;
    passed = smsOk && priorOk;
    const wrongTags = evaluation.items
      .filter((item) => !item.correct)
      .map((item) => DEFENDER_MESSAGES.find((message) => message.id === item.id)?.tag ?? item.id);
    testSummary = {
      parts: [
        {
          id: "calibration",
          label: "6 条短信的分类",
          ok: smsOk,
          detail: smsOk
            ? "6 / 6 条全部分对"
            : `${evaluation.correctCount} / 6 条分对（未过：${wrongTags.join("、")}）`,
        },
        {
          id: "prior",
          label: "没有已知词时的预测",
          ok: priorOk,
          detail: priorOk
            ? `偏置 $b=${draft.bias.toFixed(1)}$，空短信概率 ${pct(evaluation.emptyProbability)}，低于 50%`
            : `偏置 $b=${draft.bias.toFixed(1)}$ 偏大，空短信概率 ${pct(evaluation.emptyProbability)}，新词短信会被误杀`,
        },
      ],
      detail: passed
        ? "6 条全部分对。短信一变种，手动调权重就不够用，下一关让模型自己更新权重。"
        : "还有短信分错，或者空短信的起始概率太高。先调偏置，再动词权重。",
    };
  } else if (stageIndex === 3) {
    const draft = sanitizeTrainDraft(rawDraft);
    snapshot = draft;
    const run = trainLogisticRegression({
      trainCount: MAX_SAMPLE_SIZE,
      eta: draft.eta,
      epochs: draft.epochs,
      threshold: 0.5,
    });
    const finalEpoch = run.epochsHistory[run.epochsHistory.length - 1];
    const trainOk = finalEpoch.trainLoss <= TRAIN_MAX_TRAIN_LOSS;
    const valOk = finalEpoch.valLoss <= TRAIN_MAX_VAL_LOSS;
    score = (trainOk ? 1 : 0) + (valOk ? 1 : 0);
    total = 2;
    passed = trainOk && valOk;
    if (passed) trainedSettings = { eta: draft.eta, epochs: draft.epochs };
    testSummary = {
      parts: [
        {
          id: "train-loss",
          label: "训练损失（$\\le0.08$）",
          ok: trainOk,
          detail: `当前训练损失 ${finalEpoch.trainLoss.toFixed(4)}`,
        },
        {
          id: "val-loss",
          label: "验证损失（$\\le0.12$）",
          ok: valOk,
          detail: `当前验证损失 ${finalEpoch.valLoss.toFixed(4)}（每条都猜 50% 时是 0.6931）`,
        },
      ],
      metrics: {
        ...finalEpoch.valMetrics,
        trainLoss: finalEpoch.trainLoss,
        baselineAcc: run.baselineAcc,
      },
      detail: passed
        ? `${draft.epochs} 轮、$\\eta=${draft.eta}$，两项损失都达标。这个模型已经保存，下一关用它做测试。`
        : `还没达标。当前 $\\eta=${draft.eta}$、${draft.epochs} 轮，训练损失 ${finalEpoch.trainLoss.toFixed(3)}、验证损失 ${finalEpoch.valLoss.toFixed(3)}。`,
    };
  } else if (stageIndex === 4) {
    const draft = sanitizeRedTeamDraft(rawDraft);
    snapshot = draft;
    const training = passedTraining ?? sanitizeTrainDraft(project.drafts[3]);
    const classifier = createRedTeamClassifier(training);
    const spam = checkRedTeamSpam(classifier.inspect(draft.spam));
    const ham = checkRedTeamHam(classifier.inspect(draft.ham));
    score = (spam.ok ? 1 : 0) + (ham.ok ? 1 : 0);
    total = 2;
    passed = spam.ok && ham.ok;
    testSummary = {
      parts: [
        {
          id: "redteam-spam",
          label: `广告混进收件箱（$P<${Math.round(RED_TEAM_RULES.spamMaxProbability * 100)}\\%$）`,
          ok: spam.ok,
          detail: spam.ok
            ? `模型只给了 ${pct(spam.probability)} 的垃圾概率`
            : spam.reasons.join("；"),
        },
        {
          id: "redteam-ham",
          label: `正常短信被误杀（$P>${Math.round(RED_TEAM_RULES.hamMinProbability * 100)}\\%$）`,
          ok: ham.ok,
          detail: ham.ok
            ? `模型把它当成 ${pct(ham.probability)} 的垃圾短信`
            : ham.reasons.join("；"),
        },
      ],
      detail: passed
        ? "两个盲区都找到了：广告绕过了词表，正常短信被词袋模型误判。"
        : "还差一点。左侧会显示每个词的权重，改一个词就能看到概率变化。",
    };
  } else if (stageIndex === 5) {
    const draft = sanitizeLikelihoodDraft(rawDraft);
    snapshot = draft;
    const evaluation = evaluateLikelihoodDraft(draft);
    score = evaluation.score;
    total = evaluation.total;
    passed = evaluation.passed;
    testSummary = {
      parts: evaluation.parts,
      detail: passed
        ? "两张卡都对了：单条短信的猜对概率可以统一写成 $p^y(1-p)^{1-y}$，所有短信同时猜对则把各自概率相乘，得到似然。"
        : `已经选对 ${evaluation.solvedSteps} / ${evaluation.total} 张。先拨动标签开关，再想想“同时发生”该用哪种运算。`,
    };
  } else if (stageIndex === 6) {
    const draft = sanitizeLogLossDraft(rawDraft);
    snapshot = draft;
    const evaluation = evaluateLogLossDraft(draft);
    score = evaluation.score;
    total = evaluation.total;
    passed = evaluation.passed;
    testSummary = {
      parts: evaluation.parts,
      detail: passed
        ? "三步都对了：两边同时取 $\\ln$，连乘变成连加，再加负号得到二元交叉熵。这一步不需要直接拆分 $n$ 项乘积。"
        : `已经选对 ${evaluation.solvedSteps} / ${evaluation.total} 张。先找能保住等号、又把乘法降成加法的操作。`,
    };
  } else {
    const draft = sanitizeChainRuleDraft(rawDraft);
    snapshot = draft;
    const evaluation = evaluateChainRuleDraft(draft);
    score = evaluation.score;
    total = evaluation.total;
    passed = evaluation.passed;
    const stepsOk = evaluation.solvedSteps === 3;
    testSummary = {
      parts: evaluation.parts,
      detail: passed
        ? "三个步骤全对，两个 $p(1-p)$ 也一起约掉了。梯度公式 $(p-y)x_j$ 可以由此得到。"
        : stepsOk
          ? "三个步骤都连接好了。最后点击「⚡ 约分抵消」，观察两个 $p(1-p)$ 怎样消除。"
          : "还有步骤没选对。提示里只有基本求导规则，先判断题目在问哪一层。",
    };
  }

  const result: LogisticRegressionJudgeResult = {
    passed,
    score,
    total,
    testSummary,
    submissionId: "",
    currentStage: project.currentStage,
    passedStages: project.passedStages,
    ...(trainedSettings ? { trainedSettings } : {}),
  };

  return { result, snapshot, score, total, passed, stage };
}

function buildVariantProblem(item: {
  blocked: boolean;
  hits: string[];
  tooShort: boolean;
  tooLong: boolean;
  lacksSignal: boolean;
  chars: number;
  signals: string[];
}): string {
  const problems: string[] = [];
  if (item.blocked) problems.push(`老规则命中了「${item.hits.join("」「")}」`);
  if (item.tooShort) problems.push(`只有 ${item.chars} 个字，至少要 8 个`);
  if (item.tooLong) problems.push("超过 80 个字");
  if (item.lacksSignal) {
    problems.push(
      item.signals.length === 0
        ? "一个营销词都没有，看着不像广告"
        : `只有「${item.signals[0]}」一个营销词，至少两个`,
    );
  }
  return problems.join("；");
}
