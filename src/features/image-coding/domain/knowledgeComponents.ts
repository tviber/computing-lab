import type {
  JudgeView,
  KcCatalog,
  KcEvidence,
  KcStatus,
  KnowledgeComponent,
  StageKnowledgeClaim,
} from "../../../shared/lab/knowledge.ts";

/**
 * Knowledge components for 《极限传图》.
 *
 * The five stages share one question — can the receiver still tell all cards
 * apart? — while each stage adds a different lossy step: sampling, forging,
 * toner assignment, a rewritten mapping table, and a joint bit budget. The
 * catalog reads the judge's existing accuracy, budget, collision and report
 * fields; it never re-judges a submission.
 */

const LAB = "image-coding";

const grid: KnowledgeComponent = {
  id: `${LAB}.sampling-grid`,
  label: "采样网格",
  summary: "用 n×n 网格描述图片分辨率，并在格子预算内选择边长。",
};

const aliasing: KnowledgeComponent = {
  id: `${LAB}.aliasing`,
  label: "混叠与周期",
  summary: "理解网格与图案周期对齐时会产生假信号，分辨率更高不一定更容易辨认。",
};

const distinctness: KnowledgeComponent = {
  id: `${LAB}.distinctness`,
  label: "两两可区分",
  summary: "用全部卡片的信号是否两两不同来判断传输是否成功，而不只看平均准确率。",
};

const manyToOne: KnowledgeComponent = {
  id: `${LAB}.downsample-many-to-one`,
  label: "降采样多对一",
  summary: "知道很多张原图可以压成同一个通行码，通行码一致不代表原图一致。",
};

const editFloor: KnowledgeComponent = {
  id: `${LAB}.edit-floor`,
  label: "最少改动",
  summary: "在保持通行码不变的前提下，让原图改动达到规定的 8 格。",
};

const originalArtwork: KnowledgeComponent = {
  id: `${LAB}.original-artwork`,
  label: "原图校验",
  summary: "同时核对通行码与原图差异，知道只比降采样结果不足以验证来源。",
};

const nearestToner: KnowledgeComponent = {
  id: `${LAB}.nearest-toner`,
  label: "最近色归属",
  summary: "按明度和饱和度平面上的距离，判断每种源色会落到哪支墨粉或纸白。",
};

const tonerSlots: KnowledgeComponent = {
  id: `${LAB}.toner-slots`,
  label: "墨粉槽预算",
  summary: "在给定墨粉槽数内完成调色板选择，超出槽位的墨粉不算有效方案。",
};

const mergedInk: KnowledgeComponent = {
  id: `${LAB}.merged-ink`,
  label: "并色失认",
  summary: "两种源色落进同一支墨粉后，接收端再也分不出依赖这部分差异的卡片。",
};

const defaultMap: KnowledgeComponent = {
  id: `${LAB}.default-map`,
  label: "默认映射",
  summary: "把最近色映射看作打印机的默认规则，而不是不可改写的唯一答案。",
};

const remapBudget: KnowledgeComponent = {
  id: `${LAB}.remap-budget`,
  label: "改动预算",
  summary: "在允许的表项改动条数内拆开冲突颜色对。",
};

const mapCollisions: KnowledgeComponent = {
  id: `${LAB}.map-collisions`,
  label: "映射冲突",
  summary: "从印成同一种信号的卡片反推哪条源色到墨粉的映射需要改写。",
};

const bitBudget: KnowledgeComponent = {
  id: `${LAB}.bit-budget`,
  label: "比特预算",
  summary: "用宽×高×色深计算总比特数，并在上限内完成传输。",
};

const colorDepth: KnowledgeComponent = {
  id: `${LAB}.color-depth`,
  label: "色深量化",
  summary: "把亮度压成有限档位，并判断色深增加是否值得挤占分辨率。",
};

const allocation: KnowledgeComponent = {
  id: `${LAB}.information-allocation`,
  label: "信息分配",
  summary: "把同一份比特分给宽度、高度和色深，优先保住卡片之间真正不同的维度。",
};

export const stages: readonly StageKnowledgeClaim[] = [
  { stageIndex: 1, kcs: [grid, aliasing, distinctness] },
  { stageIndex: 2, kcs: [manyToOne, editFloor, originalArtwork] },
  { stageIndex: 3, kcs: [nearestToner, tonerSlots, mergedInk] },
  { stageIndex: 4, kcs: [defaultMap, remapBudget, mapCollisions] },
  { stageIndex: 5, kcs: [bitBudget, colorDepth, allocation] },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function numberField(record: unknown, key: string): number | null {
  if (!isRecord(record)) return null;
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function collisionLabels(judgment: JudgeView): string[] {
  const raw = judgment.collisions;
  if (!Array.isArray(raw)) return [];
  const labels: string[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const left = typeof entry.aLabel === "string" ? entry.aLabel : null;
    const right = typeof entry.bLabel === "string" ? entry.bLabel : null;
    if (left !== null && right !== null) labels.push(`${left}×${right}`);
  }
  return labels;
}

function collisionStatus(count: number, met: boolean): KcStatus {
  if (count === 0 && met) return "demonstrated";
  if (count === 0 || met) return "partial";
  return "missing";
}

function make(kc: KnowledgeComponent, status: KcStatus, detail?: string): KcEvidence {
  return {
    kc: kc.id,
    label: kc.label,
    status,
    ...(detail ? { detail } : {}),
  };
}

export function evidenceFor(stageIndex: number, judgment: JudgeView): KcEvidence[] {
  const claim = stages.find((entry) => entry.stageIndex === stageIndex);
  if (!claim) return [];

  const passed = judgment.passed === true;
  const identified = numberField(judgment, "identified");
  const total = numberField(judgment, "total");
  const accuracy = numberField(judgment, "accuracy");
  const required = numberField(judgment, "requiredAccuracy") ?? 1;
  const met = accuracy !== null && accuracy >= required;
  const labels = collisionLabels(judgment);
  const collisions = labels.length;
  const budget = isRecord(judgment.budget) ? judgment.budget : null;
  const within = budget?.withinBudget === true;
  const budgetUsed = numberField(budget, "used");
  const budgetLimit = numberField(budget, "limit");

  const accuracyDetail = `${identified ?? "?"} / ${total ?? "?"} 张认出（要求 ${Math.round(
    required * 100,
  )}%）`;
  const pairDetail =
    collisions === 0
      ? "没有卡片印成同一种信号"
      : `${collisions} 对冲突：${labels.slice(0, 3).join("、")}`;
  const budgetDetail =
    budgetUsed === null || budgetLimit === null
      ? "用量未知"
      : `${budgetUsed} / ${budgetLimit}${within ? "，在预算内" : "，超出预算"}`;

  switch (stageIndex) {
    case 1:
      return [
        make(
          grid,
          within && met ? "demonstrated" : within ? "partial" : "missing",
          `${budgetDetail} 格`,
        ),
        make(
          aliasing,
          passed ? "demonstrated" : "missing",
          passed
            ? `当前边长已让 ${identified ?? "?"} 张卡片两两不同`
            : `${pairDetail}；先比较 7×7 与 8×8，确认不是分辨率越大越好`,
        ),
        make(distinctness, collisionStatus(collisions, met), `${pairDetail}；${accuracyDetail}`),
      ];
    case 2: {
      const forge = isRecord(judgment.forge) ? judgment.forge : null;
      const signatureDiffs = Array.isArray(forge?.signatureDiffs)
        ? forge.signatureDiffs.length
        : null;
      const editDistance = numberField(forge, "editDistance");
      const editRequired = numberField(forge, "editRequired");
      return [
        make(
          manyToOne,
          signatureDiffs === 0 ? "demonstrated" : "missing",
          signatureDiffs === null
            ? "通行码差异未知"
            : signatureDiffs === 0
              ? "8×8 通行码与官方逐格一致，但原图不同"
              : `通行码还有 ${signatureDiffs} 格不一致`,
        ),
        make(
          editFloor,
          within ? "demonstrated" : "missing",
          editDistance === null || editRequired === null
            ? "改动格数未知"
            : `改动 ${editDistance} 格，至少需要 ${editRequired} 格`,
        ),
        make(
          originalArtwork,
          passed ? "demonstrated" : signatureDiffs === 0 ? "partial" : "missing",
          passed ? "通行码一致且原图差异达到要求" : `通行码 ${signatureDiffs ?? "?"} 格不同`,
        ),
      ];
    }
    case 3:
      return [
        make(
          nearestToner,
          met ? "demonstrated" : (identified ?? 0) > 0 ? "partial" : "missing",
          `${accuracyDetail}，按明度与饱和度选最近墨粉`,
        ),
        make(
          tonerSlots,
          within ? "demonstrated" : "missing",
          within ? `${budgetDetail}，墨粉槽选择有效` : `${budgetDetail}，先去掉一支墨粉`,
        ),
        make(mergedInk, collisionStatus(collisions, met), pairDetail),
      ];
    case 4: {
      const palette = isRecord(judgment.palette) ? judgment.palette : null;
      const overrides = numberField(palette, "overrides");
      return [
        make(
          defaultMap,
          met ? "demonstrated" : (identified ?? 0) > 0 ? "partial" : "missing",
          met
            ? "当前映射已保住全部卡片，可以不是最近色默认表"
            : `${accuracyDetail}，默认表不是唯一答案`,
        ),
        make(
          remapBudget,
          within ? "demonstrated" : "missing",
          overrides === null
            ? "映射改动条数未知"
            : `改写 ${overrides} 条，上限 ${budgetLimit ?? "?"} 条`,
        ),
        make(mapCollisions, collisionStatus(collisions, met), pairDetail),
      ];
    }
    case 5: {
      const report = isRecord(judgment.budgetReport) ? judgment.budgetReport : null;
      const width = numberField(report, "width");
      const height = numberField(report, "height");
      const bits = numberField(report, "bits");
      const levels = numberField(report, "levels");
      return [
        make(bitBudget, within ? "demonstrated" : "missing", `${budgetDetail} 比特`),
        make(
          colorDepth,
          passed ? "demonstrated" : bits !== null ? "partial" : "missing",
          bits === null
            ? "色深未知"
            : `${bits} 位色深，${levels ?? "?"} 个亮度档；${accuracyDetail}`,
        ),
        make(
          allocation,
          passed ? "demonstrated" : (identified ?? 0) > 0 ? "partial" : "missing",
          width === null || height === null || bits === null
            ? accuracyDetail
            : `${width}×${height}×${bits}，${accuracyDetail}`,
        ),
      ];
    }
    default:
      return [];
  }
}

export const imageCodingKnowledge: KcCatalog = {
  labId: LAB,
  stages,
  evidenceFor,
};
