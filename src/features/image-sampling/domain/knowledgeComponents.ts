import type {
  JudgeView,
  KcCatalog,
  KcEvidence,
  StageKnowledgeClaim,
} from "../../../shared/lab/knowledge.ts";

/**
 * Image sampling KCs.
 *
 * The judge already reports two independent numbers — how many cards stay
 * identifiable and how many cells were spent. Those are the two decisions the
 * lab teaches, so each stage carries both, plus a stage-specific third KC for
 * the axis lesson that stage introduces.
 */

const SAMPLING = "image-sampling";

const accuracy: StageKnowledgeClaim["kcs"][number] = {
  id: `${SAMPLING}.recognition-accuracy`,
  label: "辨识精度",
  summary: "选出的格子数足以让接收端把每张卡片认成唯一一张。",
};

const budget: StageKnowledgeClaim["kcs"][number] = {
  id: `${SAMPLING}.cell-budget`,
  label: "格子预算",
  summary: "在给定的格子上限内完成传输，不为分辨率无限加码。",
};

const square: StageKnowledgeClaim["kcs"][number] = {
  id: `${SAMPLING}.square-grid`,
  label: "方形网格",
  summary: "用一边长的平方描述整张图的采样量，并判断这个量够不够。",
};

const detail: StageKnowledgeClaim["kcs"][number] = {
  id: `${SAMPLING}.local-detail`,
  label: "局部细节",
  summary: "看出卡片之间的细小差异落在哪几个格子里，知道加格子是在买细节。",
};

const alignment: StageKnowledgeClaim["kcs"][number] = {
  id: `${SAMPLING}.grid-alignment`,
  label: "网格对齐",
  summary: "理解采样点落在哪里决定了打孔印记是否还读得出来。",
};

const anisotropy: StageKnowledgeClaim["kcs"][number] = {
  id: `${SAMPLING}.anisotropy`,
  label: "各向异性采样",
  summary: "分别给宽和高分配格子数，把预算花在信息更多的那一根轴上。",
};

const orientation: StageKnowledgeClaim["kcs"][number] = {
  id: `${SAMPLING}.orientation`,
  label: "方向与长宽比",
  summary: "判断图形的长边方向，并让网格的长宽比与之一致。",
};

export const stages: readonly StageKnowledgeClaim[] = [
  { stageIndex: 1, kcs: [square, budget, accuracy] },
  { stageIndex: 2, kcs: [detail, budget, accuracy] },
  { stageIndex: 3, kcs: [alignment, budget, accuracy] },
  { stageIndex: 4, kcs: [anisotropy, budget, accuracy] },
  { stageIndex: 5, kcs: [orientation, anisotropy, accuracy] },
];

function numberField(judgment: JudgeView, key: string): number | null {
  const value = judgment[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function evidenceFor(stageIndex: number, judgment: JudgeView): KcEvidence[] {
  const claim = stages.find((entry) => entry.stageIndex === stageIndex);
  if (!claim) return [];
  const accuracyValue = numberField(judgment, "accuracy");
  const identified = numberField(judgment, "identified");
  const total = numberField(judgment, "total");
  const withinBudget = judgment.withinBudget === true;
  const required = numberField(judgment, "requiredAccuracy") ?? 1;

  const accuracyDetail =
    accuracyValue === null
      ? undefined
      : `${identified ?? "?"} / ${total ?? "?"} 张认出（要求 ${Math.round(required * 100)}%）`;

  return claim.kcs.map((kc) => {
    if (kc.id === `${SAMPLING}.cell-budget`) {
      return {
        kc: kc.id,
        label: kc.label,
        status: withinBudget ? "demonstrated" : "missing",
        ...(withinBudget
          ? { detail: "格子数在上限内" }
          : { detail: "超出格子上限，先减格子再加精度" }),
      };
    }
    if (kc.id === `${SAMPLING}.recognition-accuracy`) {
      const passed = accuracyValue !== null && accuracyValue >= required;
      return {
        kc: kc.id,
        label: kc.label,
        status: passed ? "demonstrated" : accuracyValue === null ? "missing" : "partial",
        ...(accuracyDetail ? { detail: accuracyDetail } : {}),
      };
    }
    // Axis lessons: they can only be demonstrated when the run passed *and*
    // the grid shape matched the lesson, which the budget/accuracy pair proves
    // for these stages. Without richer evidence, show the stage verdict.
    return {
      kc: kc.id,
      label: kc.label,
      status: judgment.passed ? "demonstrated" : "missing",
      detail: judgment.passed ? "本关通过" : "本关未通过，先解决预算或精度",
    };
  });
}

export const imageSamplingKnowledge: KcCatalog = {
  labId: SAMPLING,
  stages,
  evidenceFor,
};
