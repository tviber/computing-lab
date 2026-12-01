/**
 * Canonical lab catalog manifest: the single declaration of every lab id,
 * public title, home-card blurb, category, and optional default
 * visibility. Pure presentation/catalog data (no React or feature imports),
 * shared by both frontend registries and server visibility/route registries.
 *
 * Adding a new lab starts here — TypeScript enforces every downstream
 * registry (`APP_LABS`, `LAB_SPECS`, `LAB_ROUTES`, and router entries) covers
 * every `LabId`.
 *
 * Entry order is the display order on the homepage, admin/teacher lab lists,
 * and class dashboard picker.
 */
export type LabCategory =
  "computer-architecture" | "data-encoding" | "information-systems" | "artificial-intelligence";

export const LAB_CATEGORY_LABELS: Record<LabCategory, string> = {
  "computer-architecture": "计算机组成",
  "data-encoding": "数据与编码",
  "information-systems": "信息系统",
  "artificial-intelligence": "人工智能",
};

export type LabMetadataEntry = {
  title: string;
  description: string;
  category: LabCategory;
  /** Labs awaiting review stay closed until an administrator opens them. */
  defaultHidden?: boolean;
  /** Class scope before an administrator saves this lab; [] means no class. */
  defaultOpenClassIds?: readonly string[] | null;
};

export const labMetadata = {
  calculator: {
    title: "实现ALU",
    description: "从半加器到完整计算器：用逻辑门逐关搭出运算电路。",
    category: "computer-architecture",
  },
  decoding: {
    title: "解码侦探",
    description:
      "同一串数字是什么，全看约定的解码规则：从字码到二进制位，再到读懂一张 BMP 图片的文件头。",
    category: "data-encoding",
  },
  "lunch-shift": {
    title: "设计餐馆系统",
    description: "两口灶、一个跑堂。你负责接单和分灶，再排先后，写规则让整家店自己跑起来。",
    category: "information-systems",
  },
  "stats-foundations": {
    title: "统计基础",
    description:
      "先拟合奶茶销量，接着核对天气预报，再估计硬币正面概率，最后用 Sigmoid 预测测验结果。",
    category: "artificial-intelligence",
  },
  "logistic-regression": {
    title: "逻辑回归",
    description: "先当黑客骗过关键词拦截器，再手调词权、训练模型，最后回头攻破自己训出来的分类器。",
    category: "artificial-intelligence",
  },
  "image-coding": {
    title: "极限传图",
    description:
      "十六张证件要穿过一条只能传格子的窄通道：先调分辨率，再造假通行证，然后用四支粉圈地、改写映射表，最后在 256 比特里决定宽度、高度和色深。",
    category: "data-encoding",
    defaultOpenClassIds: [],
  },
} as const satisfies Record<string, LabMetadataEntry>;

export type LabId = keyof typeof labMetadata;

export function labStageTitle(labId: LabId, stageTitle?: string) {
  const labTitle = labMetadata[labId].title;
  return stageTitle ? `${labTitle} - ${stageTitle}` : labTitle;
}

export const LAB_IDS = Object.keys(labMetadata) as LabId[];
