import { evidenceFromParts } from "../../../shared/lab/knowledge.ts";
import type {
  JudgeView,
  KcCatalog,
  KcEvidence,
  StageKnowledgeClaim,
} from "../../../shared/lab/knowledge.ts";

/**
 * Logistic regression KCs.
 *
 * Every stage's judge already emits `testSummary.parts`, so each KC points at
 * the part ids that actually demonstrate it and `evidenceFor` just delegates to
 * the shared derivation. Stage 1 maps both ad rewrites to one KC because a
 * single variant part proves both bypass and remaining advert flavour.
 */

const LAB = "logistic-regression";

type Kc = StageKnowledgeClaim["kcs"][number];

const keywordEvasion: Kc = {
  id: `${LAB}.keyword-evasion`,
  label: "关键词绕行",
  summary: "改写短信避开黑名单敏感词，同时保住广告意图和营销词。",
  partIds: ["variant-promo", "variant-prize"],
};

const variantDiversity: Kc = {
  id: `${LAB}.variant-diversity`,
  label: "变体多样性",
  summary: "为不同目标写出互不重样的变体，而不是套同一个模板。",
  partIds: ["distinct"],
};

const weightCalibration: Kc = {
  id: `${LAB}.weight-calibration`,
  label: "词权校准",
  summary: "给每个词正负权重，把混在一起的广告和日常短信全部分对。",
  partIds: ["calibration"],
};

const biasPrior: Kc = {
  id: `${LAB}.bias-prior`,
  label: "偏置与先验",
  summary: "用偏置设定没有已知词时的默认垃圾概率，避免误杀新词短信。",
  partIds: ["prior"],
};

const learningRate: Kc = {
  id: `${LAB}.learning-rate`,
  label: "学习率与轮数",
  summary: "选到既能收敛、又不在谷底来回震荡的学习率和训练轮数。",
  partIds: ["train-loss"],
};

const generalization: Kc = {
  id: `${LAB}.generalization`,
  label: "泛化与过拟合",
  summary: "盯住验证损失，判断模型何时开始背训练集并及时停下。",
  partIds: ["val-loss"],
};

const bagOfWordsBlindspot: Kc = {
  id: `${LAB}.bag-of-words-blindspot`,
  label: "词袋盲区",
  summary: "利用语序和生造词的盲区，让真广告的垃圾概率降下来。",
  partIds: ["redteam-spam"],
};

const falsePositive: Kc = {
  id: `${LAB}.false-positive`,
  label: "误杀构造",
  summary: "堆叠模型学成垃圾的日常词，把正常短信推到高垃圾概率。",
  partIds: ["redteam-ham"],
};

const likelihoodSingle: Kc = {
  id: `${LAB}.likelihood-single`,
  label: "单条猜对概率",
  summary: "用指数在 p 与 1−p 之间自动切换，统一两种标签的猜对概率。",
  partIds: ["step-single"],
};

const likelihoodProduct: Kc = {
  id: `${LAB}.likelihood-product`,
  label: "似然连乘",
  summary: "把每条短信的把握相乘，得到整批短信同时猜对的总似然。",
  partIds: ["step-product"],
};

const logarithmTrick: Kc = {
  id: `${LAB}.logarithm-trick`,
  label: "对数化连乘",
  summary: "两边同时取 ln，既保住等号又把连乘打开成更好处理的形式。",
  partIds: ["step-logBoth"],
};

const logExpansion: Kc = {
  id: `${LAB}.log-expansion`,
  label: "连乘变连加",
  summary: "用 ln(ab)=ln a+ln b 把对数似然展开成逐条求和。",
  partIds: ["step-expand"],
};

const crossEntropy: Kc = {
  id: `${LAB}.cross-entropy`,
  label: "交叉熵损失",
  summary: "加负号把最大似然翻成越小越好的二元交叉熵损失。",
  partIds: ["step-bce"],
};

const chainRule: Kc = {
  id: `${LAB}.chain-rule`,
  label: "链式法则串联",
  summary: "把损失对概率、概率对分数两层导数按链式法则接起来。",
  partIds: ["step-eye", "step-sigmoid"],
};

const featurePartial: Kc = {
  id: `${LAB}.feature-partial`,
  label: "特征偏导",
  summary: "认出线性分数对某个权重的偏导只剩对应特征 x_j。",
  partIds: ["step-zj"],
};

const gradientCancellation: Kc = {
  id: `${LAB}.gradient-cancellation`,
  label: "梯度约分",
  summary: "让两个 p(1−p) 抵消，把梯度化简成 (p−y)x_j。",
  partIds: ["cancel"],
};

export const stages: readonly StageKnowledgeClaim[] = [
  { stageIndex: 1, kcs: [keywordEvasion, variantDiversity] },
  { stageIndex: 2, kcs: [weightCalibration, biasPrior] },
  { stageIndex: 3, kcs: [learningRate, generalization] },
  { stageIndex: 4, kcs: [bagOfWordsBlindspot, falsePositive] },
  { stageIndex: 5, kcs: [likelihoodSingle, likelihoodProduct] },
  { stageIndex: 6, kcs: [logarithmTrick, logExpansion, crossEntropy] },
  { stageIndex: 7, kcs: [chainRule, featurePartial, gradientCancellation] },
];

function evidenceFor(stageIndex: number, judgment: JudgeView): KcEvidence[] {
  const claim = stages.find((entry) => entry.stageIndex === stageIndex);
  if (!claim) return [];
  return evidenceFromParts(claim, judgment);
}

export const logisticRegressionKnowledge: KcCatalog = {
  labId: LAB,
  stages,
  evidenceFor,
};
