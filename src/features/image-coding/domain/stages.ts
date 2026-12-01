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
  /** Narrative role for this stage: 值班员 / 伪造者 / 安检工程师 / 印刷黑客 / 总控. */
  role: string;
  mode: CodingMode;
  requiredAccuracy: 1;
  /** sampling: n² ≤ cellBudget. */
  cellBudget: number | null;
  /** pick: how many cartridges may be loaded. */
  tonerSlots: number | null;
  /** free: the welded (unchangeable) loadout. */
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
    title: "值班室撞脸",
    englishTitle: "Night Watch",
    role: "值班员",
    mode: "sampling",
    requiredAccuracy: 1,
    cellBudget: 256,
    tonerSlots: null,
    fixedLoadout: null,
    overrideBudget: null,
    bitBudget: null,
    editRequired: null,
    mission:
      "十六张边境证件要经低带宽通道逐张发到接收端。你只能发一个 $n\\times n$ 的格子图，对方拿着同一份图谱，凭格子认出是哪一张。",
    description:
      "证件只在边框、衬角、条带和微记上差几格。$n$ 太小，两张会压成同一张格子图；$n$ 太大，格子数白白超预算。先把 $n$ 调到 4，看哪两张最先撞脸。更麻烦的是混叠：格子边界和证件条带的周期对齐时，同一块里的墨被推到阈值同侧——$n=8$ 反而比 $n=7$ 更糊。",
    hint: "先点 4，再点 8，再点 7：8 不一定比 7 好。找一对撞脸的证件，看看它们原来差在哪一块，那块有多宽。",
    takeaway:
      "每个格子代表原图的一块区域：块里过半数有墨就发 1，否则发 0。两块本来不同的图案，可能因此发出完全相同的信号。分辨率不是越大越好：整数倍的错位会制造假信号。",
    judgeNote: "十六张证件的 $n\\times n$ 信号必须两两不同，且 $n^2\\le 256$。",
    probes: [4, 6, 7, 8, 10, 12, 16],
  },
  {
    index: 2,
    id: "forged-pass",
    title: "伪造通行证",
    englishTitle: "Forged Pass",
    role: "伪造者",
    mode: "forge",
    requiredAccuracy: 1,
    cellBudget: 256,
    tonerSlots: null,
    fixedLoadout: null,
    overrideBudget: null,
    bitBudget: null,
    editRequired: 8,
    mission:
      "接收端只校验 16×16 证件压成的 8×8 通行码。你要交一张自己画出来的 16×16 证件：通行码必须和官方一致，但至少改动 8 格——原样上交会被当场识破。",
    description:
      "通行码是 16×16 每 2×2 一块的多数表决结果。想在块里改掉一格却不改结果，就得先看清这一块原来的多数站在哪一边。",
    hint: "找一块四格里三格同色的地方，把那一格翻过来：三比一仍然过半数，通行码不变，但你已经改了图。",
    takeaway:
      "降采样是单向的：很多不同的原图压出同一个通行码。这正是伪造能成立的原因，也是校验必须比对原图而不是只比通行码的原因。",
    judgeNote: "你的 16×16 图降采样后必须逐格等于官方 8×8 通行码，且与官方原图的差异不少于 8 格。",
    probes: [],
  },
  {
    index: 3,
    id: "color-territory",
    title: "色盘圈地",
    englishTitle: "Colour Territory",
    role: "安检工程师",
    mode: "pick",
    requiredAccuracy: 1,
    cellBudget: null,
    tonerSlots: 4,
    fixedLoadout: null,
    overrideBudget: null,
    bitBudget: null,
    editRequired: null,
    mission:
      "四支粉槽，八种源色。每种源色印到平面距离最近的那支已装粉上，距离是 $d^2=(\\Delta L)^2+(\\Delta S)^2$，纸白永远免费。装哪四支，决定接收端还能不能分清十六张证件。",
    description:
      "色盘只按明度和饱和度分地：色相不参与距离。于是一支粉可以同时“最近”于两种色相完全不同的源色——它们就并进了同一块领地，那部分差异在印出来时消失了。",
    hint: "先装满四支试一次，看哪一对证件印成一样。再把洋红拿掉：靛青和紫檀会不会各自回到蓝和红？装得更多不一定更好。",
    takeaway:
      "量化只看最终能不能区分：粉装得越多、颜色看起来越接近，都不等于差异被保住。新装的一支可能把原本分开的两种源色重新合并。",
    judgeNote:
      "四支粉以内，且十六张证件印出来的信号必须两两不同（判题图谱含未公开证件，共 16 张）。",
    probes: [],
  },
  {
    index: 4,
    id: "map-hacker",
    title: "改写映射表",
    englishTitle: "Map Hacker",
    role: "印刷黑客",
    mode: "free",
    requiredAccuracy: 1,
    cellBudget: null,
    tonerSlots: null,
    fixedLoadout: [0, 1, 2, 3],
    overrideBudget: 4,
    bitBudget: null,
    editRequired: null,
    mission:
      "这台打印机的粉盒被焊死了：黑、靛蓝、青、绿。默认的“最近色”映射保不住全部证件。你可以亲手改写源色到粉的映射表，但最多改四条。",
    description:
      "先按默认表跑一遍，看实验台列出哪几对证件印成一样。每一对背后都有一个被吃掉的色彩差异——把其中一方的源色发配到一支空闲的粉，哪怕它并不最近。",
    hint: "一条改动常常能同时拆开好几对。先找到所有冲突都指向的那一种源色，再决定把它改派到哪里。",
    takeaway:
      "最近色只是默认规则，不是唯一正确答案。任务要求每张都能被认出时，可以把某些源色改投到更远的粉——少量、精确的改动胜过更多的粉。",
    judgeNote: "与默认映射最多相差 4 条，且十六张证件的印刷信号必须两两不同。",
    probes: [],
  },
  {
    index: 5,
    id: "bit-budget",
    title: "比特预算大战",
    englishTitle: "Bit Budget",
    role: "总控",
    mode: "budget",
    requiredAccuracy: 1,
    cellBudget: null,
    tonerSlots: null,
    fixedLoadout: null,
    overrideBudget: null,
    bitBudget: 256,
    editRequired: null,
    mission:
      "最后一关只剩 256 比特：宽 × 高 × 色深 ≤ 256。每个格子记一份平均亮度，再压成 2、4 或 8 档。分给宽度、高度还是色深，你自己决定。",
    description:
      "十六张证件的差异有的是横向一条，有的是一个角上的一小块。把比特花在差异所在的方向上，比平均撒开更值；色深和分辨率也在抢同一份预算。",
    hint: "先试 16×16×1：分辨率拉满，色深只剩黑白。再试 8×8×3：格子少一半，却多了八个灰度档。比较两者的识别数。",
    takeaway:
      "预算是乘法：宽、高、色深三者互相挤占。同一份比特，花在差异所在的方向和维度上才保得住信息。",
    judgeNote:
      "宽、高各 2..16，色深 1/2/3，且 宽×高×色深 ≤ 256；十六张证件的亮度信号必须两两不同。",
    probes: [],
  },
];

export function getCodingStage(index: number): CodingStageDef | undefined {
  return IMAGE_CODING_STAGES.find((stage) => stage.index === index);
}

/** Stages unlock in order: stage 1 is open, each later stage needs the previous pass. */
export function codingStageUnlocked(passedStages: readonly number[], index: number): boolean {
  if (!getCodingStage(index)) return false;
  return index === 1 || passedStages.includes(index - 1);
}

/** Next stage to work on: first unpassed index, capped past the last stage. */
export function nextCodingStage(passedStages: readonly number[]): number {
  for (const stage of IMAGE_CODING_STAGES) {
    if (!passedStages.includes(stage.index)) return stage.index;
  }
  return IMAGE_CODING_STAGES.length;
}
