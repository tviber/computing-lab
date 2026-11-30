import type { ChainRuleDraft, LikelihoodDraft, LogLossDraft } from "./protocol.ts";

/**
 * Three optional derivation stages. Each stage owns only the cards needed for
 * its current idea, so later notation cannot leak into an earlier puzzle.
 * The judge and UI share these pure data definitions.
 */

export type DerivationStageIndex = 5 | 6 | 7;

export type DerivationOption = {
  id: string;
  tex: string;
  note?: string;
};

export type DerivationStep = {
  id: string;
  eyebrow: string;
  question: string;
  correct: string;
  cheat: string;
  /** Formula context that should stay beside the question while it is open. */
  given?: {
    label: string;
    tex: string;
    note: string;
  };
  options: DerivationOption[];
};

export type DerivationPart = {
  id: string;
  label: string;
  ok: boolean;
  detail: string | null;
};

export type DerivationEvaluation = {
  parts: DerivationPart[];
  score: number;
  total: number;
  passed: boolean;
  solvedSteps: number;
};

export const LIKELIHOOD_CASES_TEX = String.raw`P_i(y_i)=
\begin{cases}
p_i, & y_i=1,\\
1-p_i, & y_i=0.
\end{cases}`;

export const BCE_SAMPLE_TEX = String.raw`L(p,y)=-\left[y\ln p+(1-y)\ln(1-p)\right]`;

export const LIKELIHOOD_STEPS: DerivationStep[] = [
  {
    id: "single",
    eyebrow: "第 1 节 · 一条短信的猜对概率",
    question:
      "真实标签是 $y$（垃圾 = 1，正常 = 0），模型给出的垃圾概率是 $p$。哪张卡能一个式子同时说清两种标签？",
    correct: "pow",
    cheat: String.raw`指数是 0 时，正数的 0 次方等于 1，所以可以让另一项自动消失。`,
    options: [
      {
        id: "pow",
        tex: String.raw`p^{y}(1-p)^{1-y}`,
        note: "y=1 时剩 p，y=0 时剩 1-p。",
      },
      {
        id: "swap",
        tex: String.raw`p^{1-y}(1-p)^{y}`,
        note: "两个指数写反了：y=1 时会变成 1-p。",
      },
      {
        id: "flat",
        tex: String.raw`p(1-p)`,
        note: "式子里没有 y，垃圾和正常会得到同一个值。",
      },
    ],
  },
  {
    id: "product",
    eyebrow: "第 2 节 · 一整袋短信一起猜对",
    question: "每条短信都有一条“猜对概率” $P_i$。要让 $n$ 条短信同时猜对，总把握应该怎样合起来？",
    correct: "product",
    cheat: String.raw`同时发生用乘法：第 1 条对、第 2 条也对……所有条件叠在一起。`,
    options: [
      {
        id: "product",
        tex: String.raw`L(\theta)=\prod_{i=1}^{n}P_i`,
        note: "每条都要猜对，所以把每条的把握乘起来。",
      },
      {
        id: "sum",
        tex: String.raw`\sum_{i=1}^{n}P_i`,
        note: "加法像统计总得分，不会表示“每一条都同时猜对”。",
      },
      {
        id: "last",
        tex: String.raw`P_n`,
        note: "只看最后一条，前面的短信全被丢掉了。",
      },
    ],
  },
];

export const LOGARITHM_STEPS: DerivationStep[] = [
  {
    id: "logBoth",
    eyebrow: "第 1 节 · 先决定怎么拆连乘",
    question:
      "几千个小于 1 的概率乘起来会迅速贴近 0，电脑直接存不下。等号两边先同时做什么，最能把连乘打开？",
    correct: "ln-both",
    cheat: String.raw`$\ln(ab)=\ln a+\ln b$：对数把乘法降成加法，而且两边同时取对数，等号仍然成立。`,
    options: [
      {
        id: "ln-both",
        tex: String.raw`\ln L(\theta)=\ln\!\left(\prod_{i=1}^{n}P_i\right)`,
        note: "两边同时取 ln；下一步就能把右边的连乘拆成连加。",
      },
      {
        id: "differentiate",
        tex: String.raw`\frac{d}{d\theta}L=\frac{d}{d\theta}\!\left(\prod_{i=1}^{n}P_i\right)`,
        note: "直接求导要先套乘法法则，再处理 n 项乘积的嵌套，路会陡增；先取 ln 能把乘法降成加法。",
      },
      {
        id: "square",
        tex: String.raw`L^{2}=\left(\prod_{i=1}^{n}P_i\right)^{2}`,
        note: "平方会让本来就小于 1 的数更小，数值下溢更严重。",
      },
    ],
  },
  {
    id: "expand",
    eyebrow: "第 2 节 · 连乘变连加",
    question: String.raw`把 $\ln(ab)=\ln a+\ln b$ 反复用上，$\ln L$ 会展开成什么？`,
    correct: "sum",
    cheat: String.raw`每个因子各取一次对数，连乘号 $\prod$ 换成连加号 $\sum$。`,
    options: [
      {
        id: "sum",
        tex: String.raw`\ln L=\sum_{i=1}^{n}\left[y_i\ln p_i+(1-y_i)\ln(1-p_i)\right]`,
        note: "连乘变成连加；y 仍然负责在 p 和 1-p 之间做选择。",
      },
      {
        id: "product",
        tex: String.raw`\ln L=\prod_{i=1}^{n}\left[y_i\ln p_i+(1-y_i)\ln(1-p_i)\right]`,
        note: "方向又反了：ln 的作用是把连乘拆成连加。",
      },
      {
        id: "raw-prob",
        tex: String.raw`\ln L=\sum_{i=1}^{n}P_i`,
        note: "这里只剩下原始概率之和，标签 y 和“猜对”的结构都不见了。",
      },
    ],
  },
  {
    id: "bce",
    eyebrow: "第 3 节 · 最大似然变最小损失",
    question: "训练通常把目标改写成“越小越好”。哪一种写法才是二元交叉熵损失？",
    correct: "negative",
    cheat: "在最大似然前面加负号：原来越大越好，现在反过来越小越好。",
    options: [
      {
        id: "negative",
        tex: String.raw`L_{\mathrm{BCE}}=-\sum_{i=1}^{n}\left[y_i\ln p_i+(1-y_i)\ln(1-p_i)\right]`,
        note: "负号把“最大化猜对概率”翻成“最小化交叉熵损失”。",
      },
      {
        id: "positive",
        tex: String.raw`L=\sum_{i=1}^{n}\left[y_i\ln p_i+(1-y_i)\ln(1-p_i)\right]`,
        note: "少了负号；最小化它反而会鼓励模型把猜对概率压低。",
      },
      {
        id: "one-minus",
        tex: String.raw`L=1-\sum_{i=1}^{n}\left[y_i\ln p_i+(1-y_i)\ln(1-p_i)\right]`,
        note: "减去它并没有把优化方向彻底翻转。",
      },
    ],
  },
];

export const CHAIN_RULE_STEPS: DerivationStep[] = [
  {
    id: "eye",
    eyebrow: "车厢 ① · 损失对概率",
    question: String.raw`先求 $\dfrac{\partial L}{\partial p}$。哪一张卡才是对的？`,
    correct: "quotient",
    cheat: String.raw`$(\ln u)'=u'/u$，而且 $(1-p)$ 对 $p$ 求导会翻出一个负号。`,
    given: {
      label: "损失原式",
      tex: BCE_SAMPLE_TEX,
      note: "先只看一条样本：y 是真实标签，p 是模型给出的垃圾概率。",
    },
    options: [
      {
        id: "quotient",
        tex: String.raw`-\frac{y}{p}+\frac{1-y}{1-p}`,
        note: "外层负号分别作用到两项；第二项再对 1-p 求导，负负得正。",
      },
      {
        id: "same-sign",
        tex: String.raw`-\frac{y}{p}-\frac{1-y}{1-p}`,
        note: "第二项符号错了：−ln(1−p) 对 p 求导是 +1/(1−p)。",
      },
      {
        id: "no-minus",
        tex: String.raw`\frac{y}{p}+\frac{1-y}{1-p}`,
        note: "漏掉外层负号，后面巧妙的抵消就不会发生。",
      },
    ],
  },
  {
    id: "sigmoid",
    eyebrow: "车厢 ② · 概率对分数",
    question: String.raw`$p=\sigma(z)$。Sigmoid 的导数 $\dfrac{\partial p}{\partial z}$ 是什么？`,
    correct: "p1p",
    cheat: String.raw`$\sigma'(z)=\sigma(z)\bigl(1-\sigma(z)\bigr)=p(1-p)$。`,
    options: [
      { id: "p1p", tex: String.raw`p(1-p)` },
      {
        id: "psq",
        tex: String.raw`p^{2}`,
        note: "p=0.5 时碰巧都是 0.25；换到 p=0.9，真实斜率只有 0.09，而 p² 给 0.81。",
      },
      {
        id: "inv",
        tex: String.raw`\frac{1}{1+p}`,
        note: "p=0.5 时它给出 0.67，Sigmoid 在中间的斜率只有 0.25。",
      },
    ],
  },
  {
    id: "zj",
    eyebrow: "车厢 ③ · 分数对权重",
    question: String.raw`$z=\sum_k w_kx_k+b$。对 $w_j$ 求偏导，只剩什么？`,
    correct: "xj",
    cheat: "求和里只有 w_j 那一项带着 w_j；其他项、偏置 b 和别的权重都当常数，导数为 0。",
    options: [
      { id: "xj", tex: String.raw`x_j` },
      {
        id: "sumw",
        tex: String.raw`\sum_k w_k`,
        note: "这是 z 里和权重有关的部分，不是对 w_j 的导数。",
      },
      {
        id: "one",
        tex: String.raw`1`,
        note: "只有偏置 b 的导数是 1，w_j 的导数要看它乘的特征 x_j。",
      },
    ],
  },
];

export const DERIVATION_STAGE_STEPS: Record<DerivationStageIndex, readonly DerivationStep[]> = {
  5: LIKELIHOOD_STEPS,
  6: LOGARITHM_STEPS,
  7: CHAIN_RULE_STEPS,
};

export const DERIVATIVE_RULES = [
  {
    id: "log",
    label: "对数",
    tex: String.raw`(\ln u)'=\frac{u'}{u}`,
    note: "先把里面的 u 抄进分母，再乘 u 自己的导数。",
  },
  {
    id: "sigmoid",
    label: "Sigmoid",
    tex: String.raw`\sigma'(z)=p(1-p)`,
    note: "这里 p 就是 σ(z)，曲线中间最陡，两端趋平。",
  },
  {
    id: "linear",
    label: "线性分数",
    tex: String.raw`\frac{\partial}{\partial w_j}\left(\sum_k w_kx_k+b\right)=x_j`,
    note: "对某个权重求偏导，只会留下它乘的那个特征。",
  },
] as const;

function evaluateSteps(
  steps: readonly DerivationStep[],
  picks: ReadonlyMap<string, unknown>,
): {
  parts: DerivationPart[];
  solvedSteps: number;
} {
  const parts = steps.map((step) => {
    const ok = picks.get(step.id) === step.correct;
    return {
      id: `step-${step.id}`,
      label: step.eyebrow,
      ok,
      detail: ok ? "选对了" : "这张卡片不对，再看看小抄",
    };
  });
  return { parts, solvedSteps: parts.filter((part) => part.ok).length };
}

function evaluatePicks(
  steps: readonly DerivationStep[],
  draft: LikelihoodDraft | LogLossDraft,
): DerivationEvaluation {
  const { parts, solvedSteps } = evaluateSteps(steps, new Map(Object.entries(draft)));
  return {
    parts,
    score: solvedSteps,
    total: steps.length,
    passed: solvedSteps === steps.length,
    solvedSteps,
  };
}

export function evaluateLikelihoodDraft(draft: LikelihoodDraft): DerivationEvaluation {
  return evaluatePicks(LIKELIHOOD_STEPS, draft);
}

export function evaluateLogLossDraft(draft: LogLossDraft): DerivationEvaluation {
  return evaluatePicks(LOGARITHM_STEPS, draft);
}

export function evaluateChainRuleDraft(draft: ChainRuleDraft): DerivationEvaluation {
  const { parts, solvedSteps } = evaluateSteps(CHAIN_RULE_STEPS, new Map(Object.entries(draft)));
  const cancelled = draft.cancelled === true;
  parts.push({
    id: "cancel",
    label: "约分抵消",
    ok: cancelled,
    detail: cancelled ? "两个 p(1-p) 一起划掉" : "三节拼好后，点一下 ⚡ 约分抵消",
  });
  const passed = cancelled && solvedSteps === CHAIN_RULE_STEPS.length;
  return {
    parts,
    score: parts.filter((part) => part.ok).length,
    total: parts.length,
    passed,
    solvedSteps,
  };
}

export function evaluateDerivationStage(
  stageIndex: DerivationStageIndex,
  draft: LikelihoodDraft | LogLossDraft | ChainRuleDraft,
): DerivationEvaluation {
  switch (stageIndex) {
    case 5:
      return evaluateLikelihoodDraft(draft as LikelihoodDraft);
    case 6:
      return evaluateLogLossDraft(draft as LogLossDraft);
    case 7:
      return evaluateChainRuleDraft(draft as ChainRuleDraft);
  }
}

export function likelihoodBranch(draft: LikelihoodDraft): {
  tex: string;
  caption: string;
} {
  if (draft.yCase === 1) {
    return {
      tex: String.raw`P_i=p_i`,
      caption: "y = 1：真实为垃圾，猜对就是模型给出的垃圾概率。",
    };
  }
  return {
    tex: String.raw`P_i=1-p_i`,
    caption: "y = 0：真实为正常，猜对是模型没有把它判成垃圾的概率。",
  };
}

export const BCE_TEX = String.raw`L_{\mathrm{BCE}}=-\sum_{i=1}^{n}\left[y_i\ln p_i+(1-y_i)\ln(1-p_i)\right]`;

export const CHAIN_TEX = String.raw`\frac{\partial L}{\partial w_j}=\underbrace{\frac{\partial L}{\partial p}}_{\text{损失}}\cdot\underbrace{\frac{\partial p}{\partial z}}_{\text{概率}}\cdot\underbrace{\frac{\partial z}{\partial w_j}}_{\text{权重}}`;

export const GRADIENT_TEX = String.raw`\frac{\partial L}{\partial w_j}=(p-y)\,x_j`;

export const GRADIENT_CODE = "w[j] -= eta * (p - y) * x[j]";
