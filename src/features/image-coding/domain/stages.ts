import { previousStages, stagePrerequisitesPassed } from "../../../shared/lab/stageUnlock.ts";

/**
 * The five stage contracts of 《极限传图》.
 *
 * Every stage transmits the same 16×16 border card and asks the same question —
 * "can the receiver still tell all sixteen cards apart?" — under a different
 * lossy step and a different hard budget. Both numbers are public and shown in
 * the UI; only the hidden gallery seed stays on the server.
 *
 * Stage copy carries the classroom maths: `tests/showcase/math.e2e.ts` requires
 * `$…$` formulas in stages 1 and 3, so those two missions keep their TeX.
 */

export type CodingMode = "sampling" | "forge" | "pick" | "free" | "budget";

export type CodingStageDef = {
  index: 1 | 2 | 3 | 4 | 5;
  id: "night-watch" | "forged-pass" | "color-territory" | "map-hacker" | "bit-budget";
  title: string;
  englishTitle: string;
  /** UI role for this stage: 调整采样 / 构造通行码 / 选择墨粉 / 修正映射 / 分配预算. */
  role: string;
  mode: CodingMode;
  requiredAccuracy: 1;
  /** sampling: n² ≤ cellBudget. */
  cellBudget: number | null;
  /** pick: how many cartridges may be loaded. */
  tonerSlots: number | null;
  /** free: the fixed (unchangeable) toner loadout. */
  fixedLoadout: number[] | null;
  /** free: how many table entries may differ from the printer's default. */
  overrideBudget: number | null;
  /** budget: w·h·bits ≤ bitBudget. */
  bitBudget: number | null;
  /** forge: minimum edit distance from the official artwork. */
  editRequired: number | null;
  mission: string;
  description: string;
  hint: string;
  takeaway: string;
  /** What the judge checks, phrased for the student. */
  judgeNote: string;
  /** Panel probes — never the answer. */
  probes: readonly number[];
};

export const IMAGE_CODING_STAGES: readonly CodingStageDef[] = [
  {
    index: 1,
    id: "night-watch",
    title: "采样分辨率",
    englishTitle: "Sampling Resolution",
    role: "调整采样",
    mode: "sampling",
    requiredAccuracy: 1,
    cellBudget: 256,
    tonerSlots: null,
    fixedLoadout: null,
    overrideBudget: null,
    bitBudget: null,
    editRequired: null,
    mission:
      "十六张 16×16 卡片图要逐张通过低带宽通道。你能发送的是一张 $n\\times n$ 抽样图，接收端用同一套抽样规则辨认原图。",
    description:
      "卡片图只在边框和几处细节上不同。$n$ 太小时，不同图片可能得到同一张抽样图。$n$ 太大又会超过 $n^2\\le 256$ 的格子预算。先把 $n$ 设为 4，找出最先冲突的一对。还要注意混叠：抽样网格与图案周期对齐时，$n=8$ 可能比 $n=7$ 更难分辨。",
    hint: "依次试 4、8、7，比较识别结果。找到冲突的一对，再看它们相差的区域有多宽。",
    takeaway:
      "每个抽样格检查原图对应区域：过半有墨记 $1$，否则记 $0$。不同图案可能得到相同结果。分辨率更高不一定更好，抽样位置与图案周期对齐时会产生混叠。",
    judgeNote: "十六张卡片的 $n\\times n$ 抽样结果必须两两不同，且 $n^2\\le 256$。",
    probes: [4, 6, 7, 8, 10, 12, 16],
  },
  {
    index: 2,
    id: "forged-pass",
    title: "降采样与通行码",
    englishTitle: "Downsampling & Passcode",
    role: "构造通行码",
    mode: "forge",
    requiredAccuracy: 1,
    cellBudget: 256,
    tonerSlots: null,
    fixedLoadout: null,
    overrideBudget: null,
    bitBudget: null,
    editRequired: 8,
    mission:
      "接收端只校验 16×16 卡片图降采样后的 8×8 通行码。提交一张 16×16 图：通行码与官方一致，但原图至少改动 8 格。",
    description:
      "通行码由 16×16 图按 2×2 分块、逐块多数表决得到。想改原图却保持通行码不变，先确认这一块原来的多数色。",
    hint: "找一块四格中三格同色的区域，翻转剩下那一格。三比一仍保持原多数，通行码不变，但原图已经改动。",
    takeaway:
      "降采样会丢掉细节，不同原图可能压出同一个通行码。所以只看通行码不能验证原图来源，还要校验原图差异。",
    judgeNote: "16×16 图降采样后必须逐格等于官方 8×8 通行码，且与官方原图至少相差 8 格。",
    probes: [],
  },
  {
    index: 3,
    id: "color-territory",
    title: "选择调色板",
    englishTitle: "Palette Quantization",
    role: "选择墨粉",
    mode: "pick",
    requiredAccuracy: 1,
    cellBudget: null,
    tonerSlots: 4,
    fixedLoadout: null,
    overrideBudget: null,
    bitBudget: null,
    editRequired: null,
    mission:
      "四个墨粉槽、八种源色。每种源色分配给明度和饱和度平面上最近的已装墨粉，距离公式是 $d^2=(\\Delta L)^2+(\\Delta S)^2$，纸白始终可用。选哪四种墨粉，决定接收端能否区分十六张卡片图。",
    description:
      "调色板只按明度和饱和度计算距离，色相不参与。因此同一支墨粉可能同时是两种不同色相源色的最近色，这两种源色会被印成同一种颜色。",
    hint: "先装满四支试一次，找出印成同一种结果的卡片对。去掉洋红后，观察靛青和紫檀是否分别回到蓝色和红色。墨粉更多不一定更好。",
    takeaway:
      "量化只考核最终能否区分。颜色看起来更接近，或用了更多墨粉，都不代表差异被保留。新增一种墨粉也可能把原本分开的源色重新合并。",
    judgeNote: "最多使用四支墨粉，十六张卡片的印刷结果必须两两不同。",
    probes: [],
  },
  {
    index: 4,
    id: "map-hacker",
    title: "修正颜色映射",
    englishTitle: "Remap Colours",
    role: "修正映射",
    mode: "free",
    requiredAccuracy: 1,
    cellBudget: null,
    tonerSlots: null,
    fixedLoadout: [0, 1, 2, 3],
    overrideBudget: 4,
    bitBudget: null,
    editRequired: null,
    mission:
      "这台打印机的墨粉已固定为黑、靛蓝、青、绿。默认的最近色映射无法区分全部卡片图。你可以修改源色到墨粉的映射，最多改四条。",
    description:
      "先按默认映射运行，找出印成同一种结果的卡片对。每对冲突都来自一个被合并的颜色差异。把其中一种源色改派到空闲墨粉，即使它不是最近色。",
    hint: "一条改动常常能同时拆开好几对。先找到所有冲突都指向的那一种源色，再决定把它改派到哪里。",
    takeaway:
      "最近色只是默认规则。需要区分所有卡片时，可以把少数源色改派到更远的墨粉。关键是用尽量少的改动解决冲突。",
    judgeNote: "与默认映射最多相差 4 条，且十六张卡片的印刷结果必须两两不同。",
    probes: [],
  },
  {
    index: 5,
    id: "bit-budget",
    title: "分配比特预算",
    englishTitle: "Bit Budget",
    role: "分配预算",
    mode: "budget",
    requiredAccuracy: 1,
    cellBudget: null,
    tonerSlots: null,
    fixedLoadout: null,
    overrideBudget: null,
    bitBudget: 256,
    editRequired: null,
    mission:
      "最后一关只有 256 比特：$\\text{宽}\\times\\text{高}\\times\\text{色深}\\le256$。每个像素记录平均亮度，再量化为 2、4 或 8 档。宽度、高度和色深由你分配。",
    description:
      "十六张卡片图的差异有些是横向条纹，有些只在一个角上。把比特优先分给差异所在的方向。色深和分辨率共用同一份预算。",
    hint: "先试 $16\\times16\\times1$：分辨率最高，但只有黑白。再试 $8\\times8\\times3$：像素少一半，亮度多八个档位。比较两种设置的识别结果。",
    takeaway:
      "总比特数是 $\\text{宽}\\times\\text{高}\\times\\text{色深}$，三者共用 256 比特。把预算花在差异所在的方向和维度上，才能保住区分信息。",
    judgeNote:
      "宽、高各 2..16，色深 1/2/3，且 $\\text{宽}\\times\\text{高}\\times\\text{色深}\\le256$；十六张卡片图的亮度结果必须两两不同。",
    probes: [],
  },
];

export function getCodingStage(index: number): CodingStageDef | undefined {
  return IMAGE_CODING_STAGES.find((stage) => stage.index === index);
}

/** Stages unlock in order: stage 1 is open, each later stage needs the previous pass. */
export function codingStageUnlocked(passedStages: readonly number[], index: number): boolean {
  if (!getCodingStage(index)) return false;
  return stagePrerequisitesPassed(passedStages, previousStages(index));
}

/** Next stage to work on: first unpassed index, capped past the last stage. */
export function nextCodingStage(passedStages: readonly number[]): number {
  for (const stage of IMAGE_CODING_STAGES) {
    if (!passedStages.includes(stage.index)) return stage.index;
  }
  return IMAGE_CODING_STAGES.length;
}
