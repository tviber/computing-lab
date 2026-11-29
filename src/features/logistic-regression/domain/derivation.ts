import type { DerivationDraft } from "./protocol.ts";

/**
 * The optional bonus stage: rebuild maximum likelihood → BCE → gradient by
 * picking cards, never by typing LaTeX. Every step is pure data so the judge
 * and the UI stay in sync, and the answer key lives in one place.
 */

export type DerivationOption = {
  id: string;
  tex: string;
  note?: string;
};

export type DerivationStep = {
  id: "likelihood" | "log" | "negate" | "eye" | "sigmoid" | "zj";
  eyebrow: string;
  question: string;
  correct: string;
  cheat: string;
  options: DerivationOption[];
};

export const DERIVATION_STEPS: DerivationStep[] = [
  {
    id: "likelihood",
    eyebrow: "第 1 节 · 猜对的概率",
    question:
      "一条短信的真实标签是 $y$（1 = 垃圾，0 = 正常），模型猜它是垃圾的概率是 $p$。哪张卡片能一个式子同时cover两种标签？",
    correct: "pow",
    cheat: String.raw`指数是 0 时，任何正数的 0 次方都等于 1，所以可以让一项自动消失。`,
    options: [
      {
        id: "pow",
        tex: String.raw`p^{y}(1-p)^{1-y}`,
        note: "y=1 时剩 p，y=0 时剩 1-p。",
      },
      {
        id: "swap",
        tex: String.raw`p^{1-y}(1-p)^{y}`,
        note: "把两个指数写反了：y=1 时会变成 1-p。",
      },
      {
        id: "flat",
        tex: String.raw`p(1-p)`,
        note: "这个式子和 y 无关，两种标签得到同一个值。",
      },
    ],
  },
  {
    id: "log",
    eyebrow: "第 2 节 · 连乘变连加",
    question: "几百条短信的「猜对概率」连乘，很快就小到电脑存不下。选哪张卡片把连乘变成连加？",
    correct: "ln",
    cheat: String.raw`$\ln(ab)=\ln a+\ln b$，乘法进去就变加法。`,
    options: [
      { id: "ln", tex: String.raw`\ln\!\left(\prod_i P_i\right)=\sum_i \ln P_i` },
      {
        id: "times100",
        tex: String.raw`\times 100`,
        note: "放大一百倍只是挪小数点，不会把连乘变成连加。",
      },
      {
        id: "exp",
        tex: String.raw`\exp\!\left(\sum_i P_i\right)`,
        note: "指数函数把加法变成乘法，方向正好相反。",
      },
    ],
  },
  {
    id: "negate",
    eyebrow: "第 3 节 · 最大值变最小值",
    question: "训练想让「猜对概率」越大越好，损失却习惯写成越小越好。选哪张卡片完成切换？",
    correct: "minus",
    cheat: "在前面加一个负号，越大就变成越小；求导时也会多出一个负号。",
    options: [
      { id: "minus", tex: String.raw`L=-\!\left[y\ln p+(1-y)\ln(1-p)\right]` },
      {
        id: "abs",
        tex: String.raw`L=\left|y\ln p+(1-y)\ln(1-p)\right|`,
        note: "对负数取绝对值会让它变大，最大最小就乱套了。",
      },
      {
        id: "one-minus",
        tex: String.raw`L=1-\left[y\ln p+(1-y)\ln(1-p)\right]`,
        note: "减去它对，但少了最关键的那个负号，越大反而越小得不够彻底。",
      },
    ],
  },
  {
    id: "eye",
    eyebrow: "第 4 节 · 第一节车厢",
    question: String.raw`先对 $L$ 里的 $p$ 求导，得到 $\dfrac{\partial L}{\partial p}$。哪张卡片是对的？`,
    correct: "quotient",
    cheat: String.raw`$(\ln u)'=1/u$；对 $y\ln p$ 求导得 $y/p$，再带上外面的负号。`,
    options: [
      {
        id: "quotient",
        tex: String.raw`-\frac{y}{p}+\frac{1-y}{1-p}`,
        note: "两项都带着外层的负号，第二项再对 (1-p) 求导翻出一个正号。",
      },
      {
        id: "same-sign",
        tex: String.raw`-\frac{y}{p}-\frac{1-y}{1-p}`,
        note: "第二项的正负错了：−ln(1−p) 对 p 求导是 +1 / (1−p)，负负得正。",
      },
      {
        id: "no-minus",
        tex: String.raw`\frac{y}{p}+\frac{1-y}{1-p}`,
        note: "漏掉了外层负号，后面就没法和 Sigmoid 的导数抵消。",
      },
    ],
  },
  {
    id: "sigmoid",
    eyebrow: "第 5 节 · 第二节车厢",
    question: String.raw`再看 $\dfrac{\partial p}{\partial z}$。$p=\sigma(z)$ 的导数是什么？`,
    correct: "p1p",
    cheat: String.raw`$\sigma'(z)=\sigma(z)\bigl(1-\sigma(z)\bigr)=p(1-p)$，$p=0.5$ 时最陡。`,
    options: [
      { id: "p1p", tex: String.raw`p(1-p)` },
      {
        id: "psq",
        tex: String.raw`p^{2}`,
        note: "p=0.5 时它和 p(1-p) 碰巧都是 0.25；换到 p=0.9，它给 0.81，真实斜率只有 0.09。",
      },
      {
        id: "inv",
        tex: String.raw`\frac{1}{1+p}`,
        note: "p=0.5 时它给出 0.67，而 Sigmoid 在中间的斜率只有 0.25。",
      },
    ],
  },
  {
    id: "zj",
    eyebrow: "第 6 节 · 第三节车厢",
    question: String.raw`最后 $\dfrac{\partial z}{\partial w_j}$，其中 $z=\sum_k w_k x_k+b$。对 $w_j$ 求导只剩什么？`,
    correct: "xj",
    cheat: "求和里只有 w_j 那一项还带着 w_j，其他项求导后都变成 0。",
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
        note: "只有偏置 b 的导数是 1，w_j 的导数要看它乘的那个特征。",
      },
    ],
  },
];

export const DERIVATION_TOTAL_STEPS = DERIVATION_STEPS.length + 1;

export type DerivationPart = {
  id: string;
  label: string;
  ok: boolean;
  detail: string | null;
};

export function evaluateDerivation(draft: DerivationDraft): {
  parts: DerivationPart[];
  score: number;
  total: number;
  passed: boolean;
  solvedSteps: number;
} {
  const parts: DerivationPart[] = DERIVATION_STEPS.map((step) => {
    const ok = draft[step.id] === step.correct;
    return {
      id: `step-${step.id}`,
      label: step.eyebrow,
      ok,
      detail: ok ? "选对了" : "这张卡片不对，再看看小抄",
    };
  });
  const solved = parts.filter((part) => part.ok).length;
  const cancelled = draft.cancelled === true;
  parts.push({
    id: "cancel",
    label: "约分抵消",
    ok: cancelled,
    detail: cancelled ? "两个 p(1-p) 一起划掉" : "三节拼好后，点一下 ⚡ 约分抵消",
  });
  const total = parts.length;
  const score = parts.filter((part) => part.ok).length;
  return {
    parts,
    score,
    total,
    passed: cancelled && solved === DERIVATION_STEPS.length,
    solvedSteps: solved,
  };
}

/** The formula the top board shows, driven by the student's current picks. */
export function likelihoodCard(draft: DerivationDraft): {
  tex: string;
  caption: string;
} {
  if (draft.yCase === 1) {
    return { tex: String.raw`p^{1}(1-p)^{0}=p`, caption: "y = 1：后一项的指数是 0，整项消失" };
  }
  return { tex: String.raw`p^{0}(1-p)^{1}=1-p`, caption: "y = 0：前一项的指数是 0，只剩 1-p" };
}

export const GRADIENT_TEX = String.raw`\frac{\partial L}{\partial w_j}=(p-y)\,x_j`;

export const CHAIN_TEX = String.raw`\frac{\partial L}{\partial w_j}=\underbrace{\frac{\partial L}{\partial p}}_{\text{①}}\cdot\underbrace{\frac{\partial p}{\partial z}}_{\text{②}}\cdot\underbrace{\frac{\partial z}{\partial w_j}}_{\text{③}}`;
