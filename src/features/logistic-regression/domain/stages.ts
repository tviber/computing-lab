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
    title: "先当黑客，骗过老规则",
    englishTitle: "Beat the Keyword Filter",
    kicker: "老拦截器只认几个敏感词。改两条广告，让它们大摇大摆走进收件箱。",
    description:
      "手机里装着一台老掉牙的拦截器：只要短信里出现「中奖」「免费」「点击」这类词，就直接扔进垃圾箱。你现在站在发广告那一边，任务是绕开它。",
    task: "改写两条广告，让它们都不碰到黑名单，同时至少带两个营销词（限时、名额、优惠、领取……），每条 8 到 80 字。",
    judgeNote: "判定只看两件事：老规则有没有命中，广告味儿还在不在。两条都混过去就算过关。",
    takeaway:
      "只认关键词的规则一碰就碎：换个说法、拆开写、掺点正常词，它就认不出来了。要拦住这种短信，得让程序按每个词的权重综合打分——这就是逻辑回归要做的事。",
    hints: [
      "「免费」在黑名单里，「限时」「名额」不在。把话换个说法，意思还在，词已经换了。",
      "也可以在词中间插一个空格或标点，「免 费」在老规则眼里就不再是「免费」。",
      "两条广告别写成一样的。真实世界里，骗子也不会只准备一套模板。",
    ],
  },
  {
    index: 2,
    id: "weights",
    kind: "weights",
    title: "接管拦截器，手调词权",
    englishTitle: "Hand-tuned Weights",
    kicker: "角色互换。你给每个词定分数，看红蓝词块在手机上拔河。",
    description:
      "现在你来防守。程序不再看黑名单，而是把短信里每个词的分数加起来，再用 Sigmoid 压成 0% 到 100% 的垃圾概率。概率到 50% 就拦。",
    task: "调整偏置和 8 个词的权重，把 6 条短信全部分对；没有已知词的短信，垃圾概率也要低于 50%。",
    judgeNote: "服务器会重算这 6 条短信的分类，并检查空短信的起始概率。",
    takeaway:
      "分数 $z=w\\cdot x+b$ 把出现过的词权重相加，Sigmoid 再把 $z$ 变成概率。同一句话里，正权重往上拽、负权重往下拉，最后谁力气大就听谁的。",
    hints: [
      "起始偏置 $b=+0.4$，一条全是新词的短信会有约 60% 的垃圾概率。先把 $b$ 调到 0 以下。",
      "「优惠」「名额」「领取」在正常短信里也会出现。给「同学」「明天」「一起」足够的负分，才能把它们捞回来。",
      "点一条短信，再拖一个词的滑杆，看红蓝条和概率一起动。",
    ],
  },
  {
    index: 3,
    id: "train",
    kind: "train",
    title: "让机器自己学",
    englishTitle: "Gradient Descent",
    kicker: "一千多条变种短信涌进来，手调彻底顶不住。这次让机器自己改权重。",
    description:
      "词表里有五千多个词，一个个手调不现实。模型从全 0 开始，每读一条带标签的短信，就按「猜错了多少」调整一次权重。",
    task: "调学习率 η 和训练轮数，让训练损失不高于 0.08、验证损失不高于 0.12。",
    judgeNote: "服务器会用你的 η 和轮数重新训练一遍，两项损失都达标才算过。",
    takeaway:
      "随机梯度下降每读一条短信就更新一次权重：$w_j \\leftarrow w_j-\\eta(p-y)x_j$。学习率太小走得慢，太大就会在谷底来回横跳。",
    hints: [
      "先对比 $\\eta=0.002$ 和 $\\eta=5.0$ 的曲线，再试 0.05 到 0.25 之间的值。",
      "轮数不是越多越好。验证损失开始往上翘，就是模型在背训练集了。",
      "训练完看右边的红黑榜：机器自己学出来的「最毒的词」和「最安全的词」，和你手调时的直觉一样吗？",
    ],
  },
  {
    index: 4,
    id: "redteam",
    kind: "redteam",
    title: "回头攻破自己的模型",
    englishTitle: "Red Team",
    kicker: "拿你刚训好的模型当靶子。两条短信，一条混进去，一条被误杀。",
    description:
      "模型不是万能的。它只看「有哪些词」，不看语序，也不认识词表外的新词。现在轮到你钻它的空子。",
    task: "写一条真广告，让它的垃圾概率低于 30%；再写一条正常短信，把概率吓到 70% 以上。",
    judgeNote: "服务器用你第 3 关训好的模型重算两条短信的概率，并核对广告里确实有营销词。",
    takeaway:
      "词袋模型的盲区很具体：换个语序它看不出来，生造词它直接当没看见，正常词堆多了还能把广告稀释掉。红队就是专门找这些缝的人。",
    hints: [
      "广告那条：把关键词拆开写，或者换成模型没见过的写法，概率会掉得很快。",
      "正常那条：多用模型学成「垃圾」的词，再配上日常语气。语序它根本读不懂。",
      "写的时候盯着右边的概率和左边的词块瀑布，改一个词就能看到数字跳。",
    ],
  },
  {
    index: 5,
    id: "derivation",
    kind: "bonus",
    title: "公式消消乐",
    englishTitle: "Bonus · Derive It",
    optional: true,
    kicker: "选做挑战：从最大似然一路推到 $(p-y)x_j$，全程只点卡片，不用打公式。",
    description:
      "前面你一直在调参数。这一关把梯度公式拆开，看看那个漂亮的 $(p-y)x_j$ 到底是怎么从「让猜对的概率最大」一步步变出来的。",
    task: "上半场把「猜对概率」变成交叉熵损失，下半场拆开链式法则的三节车厢，最后亲手点一下约分。",
    judgeNote: "六节各选一张卡片，再点一次「约分抵消」，全对才算通关。选错不扣分，可以一直换。",
    takeaway:
      "最大似然 → 取对数 → 加负号，得到交叉熵；链式法则里分子分母的两个 $p(1-p)$ 正好抵消，只剩 $(p-y)$。这就是代码里 `w[j] -= eta * (p - y) * x[j]` 的来历。",
    hints: [
      "拿不准就展开「小抄」，一行导数公式就够用了。",
      "第 4 节和第 5 节要一起看：一个留下 $p(1-p)$ 在分母，一个在分子，才能约掉。",
      "推导完可以顺手去下面的切片台，亲手推一格权重，看损失怎么下坡。",
    ],
  },
];

export const LOGISTIC_REGRESSION_CORE_STAGES = LOGISTIC_REGRESSION_STAGES.filter(
  (stage) => !stage.optional,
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
    return LOGISTIC_REGRESSION_CORE_STAGES.every((core) => passedStages.includes(core.index));
  }
  return LOGISTIC_REGRESSION_CORE_STAGES.every(
    (core) => core.index >= stage.index || passedStages.includes(core.index),
  );
}

/**
 * Next stage the student should open. Once every core stage is passed we
 * return `stageCount + 1` so home progress reads "4 / 4" instead of "3 / 4",
 * matching the convention lunch-shift already uses.
 */
export function nextLogisticRegressionStage(passedStages: readonly number[]): number {
  for (const stage of LOGISTIC_REGRESSION_CORE_STAGES) {
    if (!passedStages.includes(stage.index)) return stage.index;
  }
  return LOGISTIC_REGRESSION_CORE_STAGES.length + 1;
}
