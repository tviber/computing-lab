import { stagePrerequisitesPassed } from "../../../shared/lab/stageUnlock.ts";

export type LogisticRegressionStageKind = "hack" | "weights" | "train" | "redteam" | "bonus";

export type LogisticRegressionStageDef = {
  index: number;
  id: string;
  kind: LogisticRegressionStageKind;
  title: string;
  englishTitle: string;
  /** One line for the intro card. */
  kicker: string;
  description: string;
  task: string;
  judgeNote: string;
  takeaway: string;
  hints: string[];
  optional?: boolean;
};

export const TRAIN_MAX_TRAIN_LOSS = 0.08;
export const TRAIN_MAX_VAL_LOSS = 0.12;

export const LOGISTIC_REGRESSION_STAGES: LogisticRegressionStageDef[] = [
  {
    index: 1,
    id: "hack",
    kind: "hack",
    title: "绕过关键词过滤",
    englishTitle: "Beat the Keyword Filter",
    kicker: "老拦截器只检查几个敏感词。改两条广告，让它们通过过滤，进入收件箱。",
    description:
      "手机里的拦截器只要看到「中奖」「免费」「点击」等词，就把短信判为垃圾。你现在要写广告，并绕过这套规则。",
    task: "改写两条广告，让它们都不碰到黑名单，同时至少带两个营销词（限时、名额、优惠、领取……），每条 8 到 80 字。",
    judgeNote: "判定检查两件事。老规则有没有命中，广告词是否还在。两项都符合就算通过。",
    takeaway:
      "只检查关键词的规则很容易被改写绕开。要识别这类短信，需要程序根据每个词的权重综合打分，这就是逻辑回归要做的事。",
    hints: [
      "「免费」在黑名单里，「限时」「名额」不在。换一种说法，保留广告意思，避开原词。",
      "也可以在词中间插入空格或标点，「免 费」就不再匹配「免费」。",
      "两条广告不要写成同一个模板。真实发送者也会准备多种变体。",
    ],
  },
  {
    index: 2,
    id: "weights",
    kind: "weights",
    title: "手动调整词权重",
    englishTitle: "Hand-tuned Weights",
    kicker: "这一关由你设置每个词的权重，观察正负分数怎样改变垃圾概率。",
    description:
      "现在由你负责拦截。程序把短信里每个词的权重相加，再用 Sigmoid 转成 $0\\%$ 到 $100\\%$ 的垃圾概率。概率达到 $50\\%$ 就拦截。",
    task: "调整偏置和 8 个词的权重，把 6 条短信全部分对。没有已知词的短信，垃圾概率也要低于 $50\\%$。",
    judgeNote: "服务器会重算这 6 条短信的分类，并检查空短信的起始概率。",
    takeaway:
      "分数 $z=w\\cdot x+b$ 是词权重之和，Sigmoid 再把 $z$ 转成概率。正权重提高垃圾概率，负权重降低垃圾概率。",
    hints: [
      "起始偏置 $b=+0.4$，一条全是新词的短信会有约 $60\\%$ 的垃圾概率。先把 $b$ 调到 $0$ 以下。",
      "「优惠」「名额」「领取」在正常短信里也会出现。给「同学」「明天」「一起」足够的负分，才能把它们捞回来。",
      "点一条短信，再拖动词的滑杆，观察权重和概率怎样变化。",
    ],
  },
  {
    index: 3,
    id: "train",
    kind: "train",
    title: "训练分类模型",
    englishTitle: "Gradient Descent",
    kicker: "一千多条变种短信出现后，手动调权重已经不够用。这一关让程序自己更新权重。",
    description:
      "词表有五千多个词，逐个手动调整不现实。模型从全 $0$ 权重开始，每读一条带标签的短信，就按预测误差更新一次权重。",
    task: "调学习率 $\\eta$ 和训练轮数，让训练损失不高于 $0.08$、验证损失不高于 $0.12$。",
    judgeNote: "服务器会用你的 $\\eta$ 和轮数重新训练一遍，两项损失都达标才算过。",
    takeaway:
      "随机梯度下降每读一条短信更新一次权重：$w_j \\leftarrow w_j-\\eta(p-y)x_j$。学习率太小时收敛慢，太大时会在最优点附近反复震荡。",
    hints: [
      "先对比 $\\eta=0.002$ 和 $\\eta=5.0$ 的曲线，再试 0.05 到 0.25 之间的值。",
      "轮数不是越多越好。验证损失开始往上翘，就是模型在背训练集了。",
      "训练后查看右侧词权重：高垃圾权重词和低垃圾权重词，与手动调整时的判断是否一致？",
    ],
  },
  {
    index: 4,
    id: "redteam",
    kind: "redteam",
    title: "测试模型盲区",
    englishTitle: "Red Team",
    kicker: "用刚训练好的模型做测试：一条广告要通过，一条正常短信要被误判。",
    description:
      "模型只检查「出现了哪些词」，不处理语序，也不认识词表外的新词。这一关要利用这些盲区。",
    task: "写一条真广告，让它的垃圾概率低于 30%。再写一条正常短信，把概率提高到 70% 以上。",
    judgeNote: "服务器用你第 3 关训好的模型重算两条短信的概率，并核对广告里确实有营销词。",
    takeaway:
      "词袋模型有三个具体盲区。它不看语序，不认识词表外的新词，也会被大量正常词稀释。测试任务就是找出这些盲区。",
    hints: [
      "广告那条：把关键词拆开写，或换成模型没见过的写法，概率会明显下降。",
      "正常那条：多用模型学成「垃圾」的词，再配上日常语气。模型读不出语序。",
      "观察右侧概率和左侧词权重，改一个词就能看到数字变化。",
    ],
  },
  {
    index: 5,
    id: "likelihood",
    kind: "bonus",
    title: "Bonus 1 · 猜对的概率",
    englishTitle: "Bonus · Likelihood",
    optional: true,
    kicker: "选做挑战：先写出一个能同时表示垃圾和正常的猜对概率，再把多条短信的概率乘起来。",
    description:
      "模型会给每条短信一个「这是垃圾」的概率。真实标签只有垃圾和正常两种情况。先写出一个能自动切换这两种情况的猜对概率，再计算多条短信同时猜对的概率。",
    task: "选对两张卡：一条短信的统一写法，以及 $n$ 条短信同时猜对时的总概率。",
    judgeNote: "两张卡都选对才算完成。选错不扣分，可以继续换。",
    takeaway:
      "单条短信猜对的概率是 $p^y(1-p)^{1-y}$。所有短信同时猜对，就把每条的概率相乘，得到似然 $L(\\theta)=\\prod_i P_i$。",
    hints: [
      "切换「真实标签」，观察指数变成 $0$ 还是 $1$。",
      "「每条都猜对」表示同时发生，概率应相乘，不是相加。",
      "不确定时展开提示。这里只需要理解指数和乘法的含义。",
    ],
  },
  {
    index: 6,
    id: "log-likelihood",
    kind: "bonus",
    title: "Bonus 2 · 连乘变连加",
    englishTitle: "Bonus · Log-Likelihood",
    optional: true,
    kicker:
      "选做挑战：很多小概率相乘会接近 $0$，电脑可能存不下。你需要选择一个运算，把连乘稳定地转成连加。",
    description:
      "几百上千个小于 $1$ 的概率相乘，结果会迅速接近 $0$。直接对连乘求导，乘法嵌套会越来越复杂。这一关先找一个保持等号、又能把乘法变成加法的操作。",
    task: "依次选对三步：等式两边同时做什么、展开成什么、怎样把它改写成越小越好的损失。",
    judgeNote: "三步都选对才算完成。每一步都可以展开提示。",
    takeaway:
      "两边同时取 $\\ln$，连乘变成连加。再加负号，就得到二元交叉熵 $L_{\\mathrm{BCE}}$。这样计算更稳定，也便于继续求导。",
    hints: [
      "对乘积取对数，等于把每个因子的对数相加。",
      "「两边同时取 $\\ln$」保持等号成立。直接对乘积求导会让步骤更复杂。",
      "最大似然想变大，损失想变小。最后需要一个负号来翻转方向。",
    ],
  },
  {
    index: 7,
    id: "chain-rule",
    kind: "bonus",
    title: "Bonus 3 · 链式法则",
    englishTitle: "Bonus · Chain Rule",
    optional: true,
    kicker: "选做挑战：把 BCE、Sigmoid 和线性分数接成一条求导链，完成两层变化并约分。",
    description:
      "损失先依赖概率，概率来自 Sigmoid，Sigmoid 又依赖线性分数。三个求导步骤串起来，就是链式法则。提示里只给基本求导规则，三个步骤需要你自己连接。",
    task: "依次选出三个步骤的导数。概率这一步先按复合函数链式法则展开，三个步骤都选对后点击「⚡ 约分抵消」，得到 $(p-y)x_j$。",
    judgeNote: "三个步骤都选对，再完成约分，才算通过。",
    takeaway:
      "两层的 $p(1-p)$ 正好抵消，链式法则化简为 $(p-y)x_j$。这就是训练代码里 `w[j] -= eta * (p - y) * x[j]` 的来历。",
    hints: [
      "提示里的每条规则只做一个小变换。先判断当前在问哪一层。",
      "第 ① 步带外层负号。第 ② 步把 $p$ 写成 $g(f(z))$，先求外层导数，再乘内层导数。",
      "三个步骤连接好后，分子和分母中相同的因子才能约掉。",
    ],
  },
];

export const LOGISTIC_REGRESSION_CORE_STAGES = LOGISTIC_REGRESSION_STAGES.filter(
  (stage) => !stage.optional,
);

const LOGISTIC_REGRESSION_OPTIONAL_STAGES = LOGISTIC_REGRESSION_STAGES.filter(
  (stage) => stage.optional,
);

export const LOGISTIC_REGRESSION_OPTIONAL_INDEXES = LOGISTIC_REGRESSION_OPTIONAL_STAGES.map(
  (stage) => stage.index,
);

export function getLogisticRegressionStage(index: number): LogisticRegressionStageDef | undefined {
  return LOGISTIC_REGRESSION_STAGES.find((stage) => stage.index === index);
}

export function logisticRegressionStageUnlocked(
  passedStages: readonly number[],
  index: number,
): boolean {
  const stage = getLogisticRegressionStage(index);
  if (!stage) return false;
  if (stage.optional) {
    const coreDone = LOGISTIC_REGRESSION_CORE_STAGES.every((core) =>
      passedStages.includes(core.index),
    );
    if (!coreDone) return false;
    return stagePrerequisitesPassed(
      passedStages,
      LOGISTIC_REGRESSION_OPTIONAL_STAGES.filter((optional) => optional.index < stage.index).map(
        (optional) => optional.index,
      ),
    );
  }
  return stagePrerequisitesPassed(
    passedStages,
    LOGISTIC_REGRESSION_CORE_STAGES.filter((core) => core.index < stage.index).map(
      (core) => core.index,
    ),
  );
}

/**
 * Next incomplete stage, core first and then the optional derivation chain.
 * Home clamps the core progress independently, so after stage 4 it still reads
 * "4 / 4" even while the optional stages continue at 5–7.
 */
export function nextLogisticRegressionStage(passedStages: readonly number[]): number {
  for (const stage of LOGISTIC_REGRESSION_CORE_STAGES) {
    if (!passedStages.includes(stage.index)) return stage.index;
  }
  for (const stage of LOGISTIC_REGRESSION_OPTIONAL_STAGES) {
    if (!passedStages.includes(stage.index)) return stage.index;
  }
  return LOGISTIC_REGRESSION_STAGES[LOGISTIC_REGRESSION_STAGES.length - 1].index;
}
