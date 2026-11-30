import type {
  JudgeView,
  KcCatalog,
  KcEvidence,
  KnowledgeComponent,
  StageKnowledgeClaim,
} from "../../../shared/lab/knowledge.ts";

/**
 * Color-quantization KCs.
 *
 * The judge returns one accuracy pair (identified / total), one budget usage
 * (toner slots or mapping overrides), and the concrete confusion pairs plus
 * the merged parts of the first failing case. Those are the decisions the lab
 * teaches, so every stage maps its KCs onto them rather than onto the stage
 * verdict. The guided nearest-toner exercise at stage 1 runs in the browser
 * and never reaches the judge; its KC is credited from the printed gallery,
 * and the detail says so.
 */

const LAB = "color-quantization";

const nearestRule: KnowledgeComponent = {
  id: `${LAB}.nearest-toner-rule`,
  label: "最近色规则",
  summary: "说出每种源色会落到离它最近的已装墨粉或纸白上。",
};

const tonerCount: KnowledgeComponent = {
  id: `${LAB}.toner-count`,
  label: "墨粉数量",
  summary: "用给定数量的墨粉覆盖整组配色，知道少装一种合并哪些颜色。",
};

const collisionLoss: KnowledgeComponent = {
  id: `${LAB}.collision-loss`,
  label: "并色失认",
  summary: "两个源色落进同一只粉后，接收端就再也分不出对应的成员。",
};

const paletteChoice: KnowledgeComponent = {
  id: `${LAB}.palette-choice`,
  label: "调色板选择",
  summary: "按必须拆开的颜色对挑粉，而不是照搬三原色或印刷四色。",
};

const keyPairs: KnowledgeComponent = {
  id: `${LAB}.key-pairs`,
  label: "关键色对",
  summary: "找出最容易被印成同一张的颜色对，并用它决定要装哪几种粉。",
};

const slotBudget: KnowledgeComponent = {
  id: `${LAB}.slot-budget`,
  label: "粉槽预算",
  summary: "在给定的粉槽上限内完成印刷，超出的墨粉不计入有效方案。",
};

const accuracyThreshold: KnowledgeComponent = {
  id: `${LAB}.accuracy-threshold`,
  label: "达标比例",
  summary: "用可认出成员的比例判断是否达标，而不是要求每台都认得出。",
};

const sacrifice: KnowledgeComponent = {
  id: `${LAB}.sacrifice`,
  label: "主动取舍",
  summary: "槽位不足时放弃最贵的颜色对，把有限的粉留给更多成员。",
};

const additiveTrap: KnowledgeComponent = {
  id: `${LAB}.additive-trap`,
  label: "加粉反噬",
  summary: "新增的粉会改写最近色归属，可能把原本分开的颜色重新合并。",
};

const reassignment: KnowledgeComponent = {
  id: `${LAB}.reassignment`,
  label: "归属重排",
  summary: "换粉会连带改变一批源色的落点，要整体复查而非只看新粉。",
};

const remap: KnowledgeComponent = {
  id: `${LAB}.override-remap`,
  label: "改投拆对",
  summary: "把一方源色改投到更远的粉，用少量改动拆开冲突的颜色对。",
};

const overrideBudget: KnowledgeComponent = {
  id: `${LAB}.override-budget`,
  label: "改动预算",
  summary: "在允许的改动条数内改写映射表，超出的改动不算有效方案。",
};

export const stages: readonly StageKnowledgeClaim[] = [
  { stageIndex: 1, kcs: [nearestRule, tonerCount, collisionLoss] },
  { stageIndex: 2, kcs: [paletteChoice, keyPairs, slotBudget] },
  { stageIndex: 3, kcs: [accuracyThreshold, sacrifice, slotBudget] },
  { stageIndex: 4, kcs: [additiveTrap, reassignment, collisionLoss] },
  { stageIndex: 5, kcs: [remap, overrideBudget, collisionLoss] },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function numberField(judgment: JudgeView, key: string): number | null {
  const value = judgment[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** `confusionPairs` as "A×B" labels, in judge order. */
function confusionLabels(judgment: JudgeView): string[] {
  const raw = judgment.confusionPairs;
  if (!Array.isArray(raw)) return [];
  const labels: string[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const a = typeof entry.aLabel === "string" ? entry.aLabel : null;
    const b = typeof entry.bLabel === "string" ? entry.bLabel : null;
    if (a !== null && b !== null) labels.push(`${a}×${b}`);
  }
  return labels;
}

/** How many parts the first failing case merged, from `counterexample.merged`. */
function mergedCount(judgment: JudgeView): number {
  const counter = judgment.counterexample;
  if (!isRecord(counter) || !Array.isArray(counter.merged)) return 0;
  let count = 0;
  for (const entry of counter.merged) {
    if (isRecord(entry) && typeof entry.part === "string") count += 1;
  }
  return count;
}

function collisionStatus(count: number, met: boolean, passed: boolean): KcEvidence["status"] {
  if (count === 0 && (met || passed)) return "demonstrated";
  if (count > 0 && met) return "partial";
  return "missing";
}

function evidenceFor(stageIndex: number, judgment: JudgeView): KcEvidence[] {
  const claim = stages.find((entry) => entry.stageIndex === stageIndex);
  if (!claim) return [];

  const accuracy = numberField(judgment, "accuracy");
  const identified = numberField(judgment, "identified");
  const total = numberField(judgment, "total");
  const required = numberField(judgment, "requiredAccuracy") ?? 1;
  const slotsUsed = numberField(judgment, "slotsUsed");
  const slotsBudget = numberField(judgment, "slotsBudget");
  const overrides = numberField(judgment, "overrides");
  const overrideBudgetValue = numberField(judgment, "overrideBudget");
  const within = judgment.withinBudget === true;
  const passed = judgment.passed === true;
  const met = accuracy !== null && accuracy >= required;
  const pairs = confusionLabels(judgment);
  const merged = mergedCount(judgment);

  const accuracyDetail = `${identified ?? "?"} / ${total ?? "?"} 认出（要求 ${Math.round(
    required * 100,
  )}%）`;
  const slotDetail =
    slotsUsed === null || slotsBudget === null
      ? "粉槽用量未知"
      : `${slotsUsed} / ${slotsBudget} 个粉槽`;
  const overrideDetail =
    overrides === null || overrideBudgetValue === null
      ? "改动条数未知"
      : `改了 ${overrides} / ${overrideBudgetValue} 条映射`;
  const pairDetail =
    pairs.length === 0
      ? "没有成员被印成一样"
      : `${pairs.length} 对印成一样：${pairs.slice(0, 3).join("、")}`;
  const mergedDetail = merged > 0 ? `，${merged} 个部件被合并` : "";

  const make = (
    kc: KnowledgeComponent,
    status: KcEvidence["status"],
    detail?: string,
  ): KcEvidence => ({
    kc: kc.id,
    label: kc.label,
    status,
    ...(detail ? { detail } : {}),
  });

  switch (stageIndex) {
    case 1:
      return [
        make(
          nearestRule,
          met ? "demonstrated" : (accuracy ?? 0) > 0 ? "partial" : "missing",
          `${accuracyDetail}；引导练习页面内自查，判题看整组结果`,
        ),
        make(
          tonerCount,
          within && met ? "demonstrated" : within ? "partial" : "missing",
          `${slotDetail}，${accuracyDetail}`,
        ),
        make(
          collisionLoss,
          collisionStatus(pairs.length, met, passed),
          `${pairDetail}${mergedDetail}`,
        ),
      ];
    case 2:
      return [
        make(
          paletteChoice,
          met && within ? "demonstrated" : met || within ? "partial" : "missing",
          `${slotDetail}，${accuracyDetail}`,
        ),
        make(keyPairs, collisionStatus(pairs.length, met, passed), `${pairDetail}${mergedDetail}`),
        make(
          slotBudget,
          within ? "demonstrated" : "missing",
          within ? `${slotDetail}，在预算内` : `${slotDetail}，超出的粉不算数`,
        ),
      ];
    case 3:
      return [
        make(
          accuracyThreshold,
          met ? "demonstrated" : (accuracy ?? 0) > 0 ? "partial" : "missing",
          accuracyDetail,
        ),
        make(
          sacrifice,
          passed ? "demonstrated" : met ? "partial" : "missing",
          passed ? `${accuracyDetail}；${pairDetail}` : `${accuracyDetail}，${pairDetail}`,
        ),
        make(
          slotBudget,
          within ? "demonstrated" : "missing",
          within ? `${slotDetail}，在预算内` : `${slotDetail}，超出的粉不算数`,
        ),
      ];
    case 4:
      return [
        make(
          additiveTrap,
          passed ? "demonstrated" : "missing",
          passed
            ? `${slotDetail} 内全认出，没被近色粉牵走`
            : `${accuracyDetail}${mergedDetail}；先比较各色到每只粉的距离`,
        ),
        make(
          reassignment,
          passed ? "demonstrated" : "missing",
          passed ? `${slotDetail} 下 ${accuracyDetail}` : `${accuracyDetail}${mergedDetail}`,
        ),
        make(
          collisionLoss,
          collisionStatus(pairs.length, met, passed),
          `${pairDetail}${mergedDetail}`,
        ),
      ];
    case 5:
      return [
        make(
          remap,
          passed ? "demonstrated" : met || (accuracy ?? 0) > 0 ? "partial" : "missing",
          passed ? `${overrideDetail}，${accuracyDetail}` : `${accuracyDetail}，${pairDetail}`,
        ),
        make(
          overrideBudget,
          within ? "demonstrated" : "missing",
          within ? `${overrideDetail}，在预算内` : `${overrideDetail}，先压回预算`,
        ),
        make(
          collisionLoss,
          collisionStatus(pairs.length, met, passed),
          `${pairDetail}${mergedDetail}`,
        ),
      ];
    default:
      return [];
  }
}

export const colorQuantizationKnowledge: KcCatalog = {
  labId: LAB,
  stages,
  evidenceFor,
};
