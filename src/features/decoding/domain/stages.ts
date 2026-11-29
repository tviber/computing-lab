import { hiddenChannelIndexForSeed } from "./rng.ts";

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

const extractionStarter = (channel: 0 | 1 | 2): string => `def decode(data):
    pixels = decode_bmp(data)
    bits = [pixel[${channel}] & 1 for row in pixels for pixel in row]
    values = []
    for i in range(0, len(bits), 8):
        value = 0
        for bit in bits[i:i + 8]:
            value = value * 2 + bit
        values.append(value)
    length = values[0]
    return "".join(chr(value) for value in values[1:1 + length])
`;

export const DECODING_STAGES: DecodingStageDef[] = [
  {
    index: 1,
    id: "cipher-note",
    title: "第一张密码纸",
    englishTitle: "The Cipher Note",
    track: "core",
    kind: "codes",
    mission: "证据盘 E-01 留下一串数字。拧动字符表，让暗号重新变成单词。",
    task: "采用输出屏上还原出的完整暗号。",
    clue: "截获记录：这段暗号以 LAB 开头。",
    hint: "ASCII 表里 65 对应 A。别假设密码纸没有被动过，用开头的已知字母反推整张表移动了多少格。",
    judgeNote: "核对还原的暗号。",
    takeaway: "数字配上字符表，才变成文字。",
    starterCode: "",
  },
  {
    index: 2,
    id: "same-digits",
    title: "0 和 1 没换密码",
    englishTitle: "Find the Boundaries",
    track: "core",
    kind: "bits",
    mission: "同一块盘上还有一行 0 和 1。找到分组边界，读出整句话。",
    task: "对齐位宽、起始偏移和位序，还原整句话。",
    clue: "完整英文句子里有空格。先找能让空格稳定出现的分组边界。",
    hint: "消息开头可能混进了几位噪声；分组宽度也不一定只有 7 和 8。",
    judgeNote: "核对还原的句子。",
    takeaway: "8 位分组让同一串数重新对齐。",
    starterCode: "",
  },
  {
    index: 3,
    id: "rescue-bmp",
    title: "救回一张 BMP",
    englishTitle: "Rescue the Cat",
    track: "core",
    kind: "bmp",
    mission: "文件头写着 BM。调节读法，把雪花拧成 E-01 里的猫。",
    task: "让猫的行、颜色和朝向全部对齐。",
    clue: "文件头的字段没有替你填好：像素起点、宽度和高度符号都要自己核对。",
    hint: "BMP 的图像数据不一定紧贴 54 字节头；顶部杂色可能来自被当成像素的扩展区。",
    judgeNote: "核对整张猫图。",
    takeaway: "宽度、起点、通道与行序共同决定画面。",
    starterCode: "",
  },
  {
    index: 4,
    id: "mystery-files",
    title: "盲盒文件法医鉴定",
    englishTitle: "Three Ways to Read",
    track: "core",
    kind: "files",
    mission: "盘里还有三个无名文件。分别接入文字、图像和声音槽，找出各自的线索。",
    task: "给每个文件采用一种读法，再提交本关。",
    hint: "一句完整的话、一只猫、一段旋律，都是能辨认的产物。",
    judgeNote: "同时核对读法和解出的产物。",
    takeaway: "同一串字节可以发声，也可以成像；读法要和格式相配。",
    starterCode: "",
  },
  {
    index: 5,
    id: "hidden-in-pixels",
    title: "位平面 X 光",
    englishTitle: "Below the Pixels",
    track: "core",
    kind: "bmp-script",
    mission: "猫图几乎没变。某一层的最低位藏着地点，用 X 光扫一遍 RGB 三个通道找到它。",
    task: "先看见密文，再按发现的通道修正 Python，把它完整提取。",
    clue: "地点写在藏密通道的最低位里；藏密通道会随证据变化。",
    hint: "像素顺序是 [R, G, B]。最低位平面里只有 0 和 1；第一个字节写着密文长度。",
    judgeNote: "核对提取出的完整密文。",
    takeaway: "最低位对颜色影响极小，却能藏下另一条消息。",
    starterCode: extractionStarter(0),
    starterVariants: [extractionStarter(0), extractionStarter(1), extractionStarter(2)],
  },
  {
    index: 6,
    id: "fix-the-decoder",
    title: "修好坏掉的 decoder",
    englishTitle: "Repair Three Cats",
    track: "core",
    kind: "repair",
    mission: "剩下三张病猫图。修好同事的 decode(data)，一次救回整批证据。",
    task: "用同一份 decode(data) 让三张猫全部恢复。",
    clue: "三只猫的宽度和高度写在卡片上。每修好一类问题，就会有一只猫亮绿。",
    hint: "BMP 把每行像素装进 4 字节一格的货架：一行占不满也要占整格。负高度表示文件已经从上往下排好。",
    judgeNote: "逐张核对三张修复图。",
    takeaway: "修好一种规则，就能批量救回同类证据。",
    starterCode: `def decode(data):
    width = int.from_bytes(bytes(data[18:22]), "little")
    signed_height = int.from_bytes(bytes(data[22:26]), "little", signed=True)
    height = abs(signed_height)
    offset = int.from_bytes(bytes(data[10:14]), "little")

    bytes_per_pixel = 3
    row_bytes = width * bytes_per_pixel
    stride = row_bytes

    pixels = []
    for y in range(height):
        row = []
        for x in range(width):
            i = offset + y * stride + x * bytes_per_pixel
            b, g, r = data[i:i + bytes_per_pixel]
            row.append([b, g, r])
        pixels.append(row)

    pixels.reverse()
    return pixels
`,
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
    Array.from({ length: index - 1 }, (_, i) => i + 1).every((previous) =>
      passedStages.includes(previous),
    )
  );
}
export function nextDecodingStage(passedStages: readonly number[]): number {
  return DECODING_STAGES.find((stage) => !passedStages.includes(stage.index))?.index ?? 7;
}
