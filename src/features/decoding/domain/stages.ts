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
    title: "第一张密码纸",
    englishTitle: "The Cipher Note",
    track: "core",
    kind: "codes",
    mission: "证据盘 E-01 留下一串数字。拧动字符表，让第一个词浮出来。",
    task: "采用输出屏上还原出的词。",
    hint: "ASCII 表里，65 对应 A；试着把偏移拨回 0。",
    judgeNote: "核对还原的词。",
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
    task: "切换分组规则，还原整句话。",
    hint: "每 8 位一个字节，从左边最高位开始读。",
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
    mission: "文件头写着 BM。调节宽度，把雪花拧成 E-01 里的猫。",
    task: "让猫的行、颜色和朝向全部对齐。",
    hint: "文件头第 18 字节记录宽度，第 10 字节记录像素起点。",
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
    mission: "猫图几乎没变。把 X 光降到红色通道 Bit 0，找到藏起来的地点。",
    task: "先看见密文，再修正 Python 的通道选择，把它完整提取。",
    hint: "像素顺序是 [R, G, B]。选择红色通道最低位，每 8 个拼成一个字节；第一个字节写着密文长度。",
    judgeNote: "核对提取出的完整密文。",
    takeaway: "最低位对颜色影响极小，却能藏下另一条消息。",
    starterCode: `def decode(data):
    pixels = decode_bmp(data)
    # 通道选对了吗？对照 X 光里看见的线索。
    bits = [pixel[2] & 1 for row in pixels for pixel in row]
    values = []
    for i in range(0, len(bits), 8):
        value = 0
        for bit in bits[i:i + 8]:
            value = value * 2 + bit
        values.append(value)
    length = values[0]
    return "".join(chr(value) for value in values[1:1 + length])
`,
  },
  {
    index: 6,
    id: "fix-the-decoder",
    title: "修好坏掉的 decoder",
    englishTitle: "Repair Three Cats",
    track: "core",
    kind: "repair",
    mission: "剩下三张病猫图。修好同事的 decode(data)，一次救回整批证据。",
    task: "修复行步长、颜色顺序和高度符号，让三张猫全部恢复。",
    hint: "stride = (width * 3 + 3) // 4 * 4；BGR 要翻成 RGB；只有正高度需要反转行。",
    judgeNote: "逐张核对三张修复图。",
    takeaway: "修好一种规则，就能批量救回同类证据。",
    starterCode: `def decode(data):
    width = int.from_bytes(bytes(data[18:22]), "little")
    signed_height = int.from_bytes(bytes(data[22:26]), "little", signed=True)
    height = abs(signed_height)
    offset = int.from_bytes(bytes(data[10:14]), "little")
    stride = width * 3  # 每行要补齐到 4 字节
    pixels = []
    for y in range(height):
        row = []
        for x in range(width):
            i = offset + y * stride + x * 3
            b, g, r = data[i:i + 3]
            row.append([b, g, r])  # 画布需要 [R, G, B]
        pixels.append(row)
    pixels.reverse()  # 负高度本来就是从上往下
    return pixels
`,
  },
];
export const DECODING_CORE_STAGES = DECODING_STAGES;
export function getDecodingStage(index: number): DecodingStageDef | undefined {
  return DECODING_STAGES.find((stage) => stage.index === index);
}
export function starterCodeFor(stage: DecodingStageDef, seed: number): string {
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
