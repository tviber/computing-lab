import { hiddenChannelIndexForSeed } from "./rng.ts";
import { buildRepairCode, defaultRepairSlotValues } from "./repairCode.ts";
import { buildExtractionCode } from "./extractionCode.ts";
import { previousStages, stagePrerequisitesPassed } from "../../../shared/lab/stageUnlock.ts";

/** Six sequential actions on the same damaged evidence disk, E-01. */
export type DecodingKind = "codes" | "bits" | "bmp" | "bmp-script" | "files" | "repair";
/** Legacy reflection cards are accepted in old fixtures, but have no live consumer. */
export type DecodingPrompt = {
  id: string;
  prompt: string;
  options: { label: string; correct?: boolean; note?: string }[];
  reveal: string;
};
export type DecodingStageDef = {
  index: number;
  id: string;
  title: string;
  englishTitle: string;
  track: "core" | "challenge";
  railAfter?: number;
  unlockAfter?: number[];
  kind: DecodingKind;
  mission: string;
  description?: string;
  task: string;
  /** A visible detective clue, distinct from the opt-in hint. */
  clue?: string;
  hint?: string;
  judgeNote: string;
  takeaway: string;
  starterCode: string;
  starterVariants?: readonly string[];
  example?: {
    input: string;
    output?: string;
    run?: boolean;
    blankDefaults?: Record<string, string>;
  };
  prompts?: DecodingPrompt[];
};

export const DECODING_STAGES: DecodingStageDef[] = [
  {
    index: 1,
    id: "cipher-note",
    title: "还原字符编码",
    englishTitle: "The Cipher Note",
    track: "core",
    kind: "codes",
    mission: "证据盘 E-01 里有一串数字。调整字符表偏移，把它还原成单词。",
    task: "提交输出屏上还原出的完整暗号。",
    clue: "已知线索：这段暗号以 LAB 开头。",
    hint: "ASCII 表里 65 对应 A。用开头的已知字母反推字符表移动了多少格，不要假设偏移为 0。",
    judgeNote: "核对还原的暗号。",
    takeaway: "数字配上字符表，才变成文字。",
    starterCode: "",
  },
  {
    index: 2,
    id: "same-digits",
    title: "找出分组边界",
    englishTitle: "Find the Boundaries",
    track: "core",
    kind: "bits",
    mission: "同一块证据盘上还有一行 0 和 1。找到正确的分组边界，读出整句话。",
    task: "对齐位宽、起始偏移和位序，还原整句话。",
    clue: "完整英文句子里有空格。先找能让空格稳定出现的分组边界。",
    hint: "消息开头可能混入几位噪声，分组宽度也不一定是 7 或 8。",
    judgeNote: "核对还原的句子。",
    takeaway: "8 位分组让同一串数重新对齐。",
    starterCode: "",
  },
  {
    index: 3,
    id: "rescue-bmp",
    title: "修复 BMP 图像",
    englishTitle: "Rescue the Cat",
    track: "core",
    kind: "bmp",
    mission: "文件头以 BM 开头。调整像素起点、宽度和行序，把乱码还原成 E-01 里的猫图。",
    task: "让猫的行、颜色和朝向全部对齐。",
    clue: "文件头的字段没有替你填好：像素起点、宽度和高度符号都要自己核对。",
    hint: "BMP 的图像数据不一定紧贴 54 字节头。顶部杂色可能来自被当成像素的扩展区。",
    judgeNote: "核对整张猫图。",
    takeaway: "宽度、起点、通道与行序共同决定画面。",
    starterCode: "",
  },
  {
    index: 4,
    id: "mystery-files",
    title: "识别未知文件",
    englishTitle: "Three Ways to Read",
    track: "core",
    kind: "files",
    mission: "证据盘里还有三个未知文件。分别用文字、图像和声音方式读取，找出各自的线索。",
    task: "给每个文件采用一种读法，再提交本关。",
    hint: "三种文件分别能读成文字、图像或声音。",
    judgeNote: "同时核对读法和解出的产物。",
    takeaway: "同一串字节可以表示文字、图像或声音，读法必须与文件格式匹配。",
    starterCode: "",
  },
  {
    index: 5,
    id: "hidden-in-pixels",
    title: "位平面 X 光",
    englishTitle: "Below the Pixels",
    track: "core",
    kind: "bmp-script",
    mission: "猫图几乎没变，但某个颜色通道的最低位藏着地点。用 X 光查看 RGB 三个通道，找到它。",
    task: "先看见密文，再在代码插槽里点选刚才发现的通道，自动提取完整密文。",
    clue: "地点写在藏密通道的最低位里。藏密通道会随证据变化。先在 X 光下确认，再填代码插槽。",
    hint: "像素顺序是 [R, G, B]。最低位平面里只有 0 和 1。第一个字节写着密文长度。",
    judgeNote: "核对提取出的完整密文。",
    takeaway: "最低位对颜色影响很小，却可以藏下另一条消息。",
    starterCode: buildExtractionCode(0),
    starterVariants: [buildExtractionCode(0), buildExtractionCode(1), buildExtractionCode(2)],
  },
  {
    index: 6,
    id: "fix-the-decoder",
    title: "修好坏掉的 decoder",
    englishTitle: "Repair Three Cats",
    track: "core",
    kind: "repair",
    mission: "同一份 decode(data) 把三张猫图都解坏了。点击代码里高亮的 3 个插槽，改掉错误参数。",
    task: "切换 3 个插槽参数，修复三张猫图并提交同一份 decode(data)。",
    clue: "每只猫卡片都写着 width、height 和 offset。修对一处，对应猫就会立刻变绿。",
    hint: "先试插槽里的候选值。颜色不对看通道，图像倒挂看有符号高度，顶部有杂色看文件头里的像素起点。",
    judgeNote: "逐张核对三张修复图。",
    takeaway: "同一类错误可以用一条规则批量修复。",
    starterCode: buildRepairCode(defaultRepairSlotValues()),
  },
];
export const DECODING_CORE_STAGES = DECODING_STAGES;
export function getDecodingStage(index: number): DecodingStageDef | undefined {
  return DECODING_STAGES.find((stage) => stage.index === index);
}
export function starterCodeFor(stage: DecodingStageDef, seed: number): string {
  if (stage.index === 5 && stage.starterVariants?.length === 3) {
    const wrongChannel = (hiddenChannelIndexForSeed(seed) + 1) % 3;
    return stage.starterVariants[wrongChannel]!;
  }
  const pool = [stage.starterCode, ...(stage.starterVariants ?? [])];
  return pool[((seed % pool.length) + pool.length) % pool.length];
}
export function decodingStageUnlocked(passedStages: readonly number[], index: number): boolean {
  return (
    Boolean(getDecodingStage(index)) &&
    stagePrerequisitesPassed(passedStages, previousStages(index))
  );
}
export function nextDecodingStage(passedStages: readonly number[]): number {
  return DECODING_STAGES.find((stage) => !passedStages.includes(stage.index))?.index ?? 7;
}
