import type {
  JudgeView,
  KcCatalog,
  KcEvidence,
  StageKnowledgeClaim,
} from "../../../shared/lab/knowledge.ts";

/**
 * Calculator ("实现ALU") KCs.
 *
 * The judge reports `testSummary.categories` instead of `parts`: every hidden
 * case is bucketed by a category string the server test set assigns. Each KC
 * therefore names the categories it is responsible for, and a category is
 * shared by several KCs when the same cases exercise several ideas at once
 * (e.g. a half adder's truth table grades sum and carry together).
 *
 * Stages 7–8 are challenge tracks, so they are deliberately left out.
 */

const CALCULATOR = "calculator";

type Kc = StageKnowledgeClaim["kcs"][number];

const directWire: Kc = {
  id: `${CALCULATOR}.direct-wire`,
  label: "直连导线",
  summary: "把输入引脚和输出引脚直接连起来，让信号沿导线原样传递。",
};

const liveSignal: Kc = {
  id: `${CALCULATOR}.live-signal`,
  label: "实时跟随",
  summary: "接好线后能读出输出随输入实时变化，理解导线是组合通路而不是存储。",
};

const andGate: Kc = {
  id: `${CALCULATOR}.and-gate`,
  label: "AND 门",
  summary: "两个输入都为 1 时输出才为 1，用 AND 表达条件同时成立。",
};

const orGate: Kc = {
  id: `${CALCULATOR}.or-gate`,
  label: "OR 门",
  summary: "任意一个输入为 1 时输出就为 1，用 OR 表达至少一个条件成立。",
};

const xorGate: Kc = {
  id: `${CALCULATOR}.xor-gate`,
  label: "XOR 门",
  summary: "两个输入不同时输出 1、相同时输出 0，用 XOR 判断是否不同。",
};

const notGate: Kc = {
  id: `${CALCULATOR}.not-gate`,
  label: "NOT 门",
  summary: "把 0 翻成 1、把 1 翻成 0，用 NOT 对单个信号取反。",
};

const sumXor: Kc = {
  id: `${CALCULATOR}.sum-xor`,
  label: "异或求和",
  summary: "用 XOR 得到一位和位，两个输入不同时 Sum 为 1。",
};

const carryAnd: Kc = {
  id: `${CALCULATOR}.carry-and`,
  label: "与门进位",
  summary: "用 AND 得到进位，两个输入都为 1 时 Carry 为 1。",
};

const halfAdderModel: Kc = {
  id: `${CALCULATOR}.half-adder-model`,
  label: "一位加法",
  summary: "把一位加法写成 A+B=2·Carry+Sum，并让电路满足这个恒等式。",
};

const carryIn: Kc = {
  id: `${CALCULATOR}.carry-in`,
  label: "进位输入",
  summary: "把 Cin 一并相加，三个输入的和位与 Cout 都算对。",
};

const noCarryAdd: Kc = {
  id: `${CALCULATOR}.no-carry-add`,
  label: "无进位相加",
  summary: "Cin 为 0 时按半加器的方式得到正确的 Sum 与 Cout。",
};

const twoHalfAdders: Kc = {
  id: `${CALCULATOR}.two-half-adders`,
  label: "半加器级联",
  summary: "用两个半加器加一个 OR 合成全加器，理解两次进位如何合并。",
};

const zeroOperand: Kc = {
  id: `${CALCULATOR}.zero-operand`,
  label: "零操作数",
  summary: "任一加数为 0 时，和等于另一个加数且不产生多余进位。",
};

const carryChain: Kc = {
  id: `${CALCULATOR}.carry-chain`,
  label: "进位链",
  summary: "低位的进位逐级传给高位，链式进位在传递中不丢失。",
};

const overflowBit: Kc = {
  id: `${CALCULATOR}.overflow-bit`,
  label: "溢出位",
  summary: "和超过 4 位时拉高 Cout，同时输出截断后的低 4 位。",
};

const multiBitAdd: Kc = {
  id: `${CALCULATOR}.multi-bit-add`,
  label: "多位加法",
  summary: "把四个全加器串成 4 位加法器，一般加数对都能算对。",
};

const negateRecipe: Kc = {
  id: `${CALCULATOR}.negate-recipe`,
  label: "取反加一",
  summary: "对输入逐位取反再加 1，得到补码形式的相反数。",
};

const negZero: Kc = {
  id: `${CALCULATOR}.neg-zero`,
  label: "零的补码",
  summary: "输入为 0 时结果为 0，取反加一不会留下残留位。",
};

const signBoundary: Kc = {
  id: `${CALCULATOR}.sign-boundary`,
  label: "符号边界",
  summary: "输入为 8 时结果仍是 1000，4 位截断下符号位边界不溢出。",
};

const borrowHandle: Kc = {
  id: `${CALCULATOR}.borrow`,
  label: "借位处理",
  summary: "被减数小于减数时借位正确，得到补码表示的负数结果。",
};

const subZero: Kc = {
  id: `${CALCULATOR}.sub-zero`,
  label: "相等与零",
  summary: "两数相等或含 0 的减法得到 0 或原数，不出现多余位。",
};

const subMax: Kc = {
  id: `${CALCULATOR}.sub-max`,
  label: "极值相减",
  summary: "涉及 15 的减法在 4 位范围内正确截断，结果符合补码。",
};

const subBasic: Kc = {
  id: `${CALCULATOR}.sub-basic`,
  label: "一般减法",
  summary: "把减法转成加上减数的补码，一般减法对都算对。",
};

const stages: readonly StageKnowledgeClaim[] = [
  { stageIndex: 1, kcs: [directWire, liveSignal, andGate, orGate, xorGate, notGate] },
  { stageIndex: 2, kcs: [sumXor, carryAnd, halfAdderModel] },
  { stageIndex: 3, kcs: [noCarryAdd, carryIn, twoHalfAdders] },
  { stageIndex: 4, kcs: [zeroOperand, carryChain, overflowBit, multiBitAdd] },
  { stageIndex: 5, kcs: [negateRecipe, negZero, signBoundary] },
  { stageIndex: 6, kcs: [borrowHandle, subZero, subMax, subBasic] },
];

/** `testSummary.categories` keys each KC is graded on; empty means verdict-only. */
const KC_CATEGORIES: Record<string, readonly string[]> = {
  [`${CALCULATOR}.direct-wire`]: ["basic"],
  [`${CALCULATOR}.live-signal`]: [],
  [`${CALCULATOR}.and-gate`]: ["and-gate"],
  [`${CALCULATOR}.or-gate`]: ["or-gate"],
  [`${CALCULATOR}.xor-gate`]: ["xor-gate"],
  [`${CALCULATOR}.not-gate`]: ["not-gate"],
  [`${CALCULATOR}.sum-xor`]: ["basic"],
  [`${CALCULATOR}.carry-and`]: ["basic"],
  [`${CALCULATOR}.half-adder-model`]: [],
  [`${CALCULATOR}.no-carry-add`]: ["basic"],
  [`${CALCULATOR}.carry-in`]: ["carry-in"],
  [`${CALCULATOR}.two-half-adders`]: [],
  [`${CALCULATOR}.zero-operand`]: ["zero"],
  [`${CALCULATOR}.carry-chain`]: ["carry-chain"],
  [`${CALCULATOR}.overflow-bit`]: ["overflow"],
  [`${CALCULATOR}.multi-bit-add`]: ["basic"],
  [`${CALCULATOR}.negate-recipe`]: ["basic", "max"],
  [`${CALCULATOR}.neg-zero`]: ["zero"],
  [`${CALCULATOR}.sign-boundary`]: ["sign-boundary"],
  [`${CALCULATOR}.borrow`]: ["borrow"],
  [`${CALCULATOR}.sub-zero`]: ["zero"],
  [`${CALCULATOR}.sub-max`]: ["max"],
  [`${CALCULATOR}.sub-basic`]: ["basic"],
};

type CategoryBucket = { passed: number; total: number };
type CaseOutcome = { name: string; category: string; passed: boolean };

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function categoriesOf(judgment: JudgeView): Record<string, CategoryBucket> | null {
  const summary = asRecord(judgment.testSummary);
  const raw = summary ? asRecord(summary.categories) : null;
  if (!raw) return null;
  const buckets: Record<string, CategoryBucket> = {};
  for (const [key, value] of Object.entries(raw)) {
    const entry = asRecord(value);
    if (!entry) continue;
    const { passed, total } = entry;
    if (typeof passed !== "number" || typeof total !== "number") continue;
    buckets[key] = { passed, total };
  }
  return buckets;
}

function resultsOf(judgment: JudgeView): CaseOutcome[] {
  const summary = asRecord(judgment.testSummary);
  const raw = summary?.results;
  if (!Array.isArray(raw)) return [];
  const outcomes: CaseOutcome[] = [];
  for (const value of raw) {
    const entry = asRecord(value);
    if (!entry) continue;
    const { name, category, passed } = entry;
    if (typeof name !== "string" || typeof category !== "string" || typeof passed !== "boolean") {
      continue;
    }
    outcomes.push({ name, category, passed });
  }
  return outcomes;
}

function evidenceFor(stageIndex: number, judgment: JudgeView): KcEvidence[] {
  const claim = stages.find((entry) => entry.stageIndex === stageIndex);
  if (!claim) return [];
  const categories = categoriesOf(judgment);
  const results = resultsOf(judgment);

  return claim.kcs.map((kc): KcEvidence => {
    const keys = KC_CATEGORIES[kc.id] ?? [];
    const buckets = keys.flatMap((key) => {
      const bucket = categories?.[key];
      return bucket ? [{ key, ...bucket }] : [];
    });

    if (buckets.length === 0) {
      return {
        kc: kc.id,
        label: kc.label,
        status: judgment.passed ? "demonstrated" : "missing",
        detail: judgment.passed ? "整关通过" : "整关未通过",
      };
    }

    const passed = buckets.reduce((sum, bucket) => sum + bucket.passed, 0);
    const total = buckets.reduce((sum, bucket) => sum + bucket.total, 0);
    if (total > 0 && passed === total) {
      return {
        kc: kc.id,
        label: kc.label,
        status: "demonstrated",
        detail: `${passed} / ${total} 例通过`,
      };
    }

    const failed = results.find((item) => keys.includes(item.category) && !item.passed);
    const prefix = `${passed} / ${total} 例通过`;
    return {
      kc: kc.id,
      label: kc.label,
      status: passed === 0 ? "missing" : "partial",
      detail: failed ? `${prefix}，失败例：${failed.name}` : prefix,
    };
  });
}

export const calculatorKnowledge: KcCatalog = {
  labId: CALCULATOR,
  stages,
  evidenceFor,
};
