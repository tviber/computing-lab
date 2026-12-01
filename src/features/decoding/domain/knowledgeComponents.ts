import {
  partChecks,
  type JudgeView,
  type KcCatalog,
  type KcEvidence,
  type PartCheck,
  type StageKnowledgeClaim,
} from "../../../shared/lab/knowledge.ts";

/**
 * Decoding KCs.
 *
 * Part ids come from `verifyArtifact`, not from the student's payload, so they
 * are safe to group by shape:
 *
 *  - codes / bits / bmp / bmp-script report one `text` or `pixels` part, so a
 *    stage with one part cannot split failure across its KCs; each KC reports
 *    the same ratio and the detail names the first failed check.
 *  - files reports `file-<i>-decoder` plus `file-<i>-text|-pixels|-audio`; the
 *    suffix names the readout, so grouping by suffix survives any file order.
 *  - repair reports `repair-0|1|2` in the fixed offset / channels / height order.
 */

const LAB = "decoding";

type Kc = StageKnowledgeClaim["kcs"][number];
type Selector = (part: PartCheck) => boolean;
type MatchingKc = Kc & { readonly matches: Selector };
type StageRule = { stageIndex: number; kcs: readonly MatchingKc[] };

const allParts: Selector = () => true;

function partIds(...ids: string[]): Selector {
  return (part) => ids.includes(part.id);
}

function partSuffix(...suffixes: string[]): Selector {
  return (part) => suffixes.some((suffix) => part.id.endsWith(suffix));
}

/** Bare `file-<i>` parts mean the verdict list was incomplete. */
const fileDecoder: Selector = (part) => part.id.endsWith("-decoder") || /^file-\d+$/.test(part.id);

function kc(slug: string, label: string, summary: string, matches: Selector): MatchingKc {
  return { id: `${LAB}.${slug}`, label, summary, matches };
}

const rules: readonly StageRule[] = [
  {
    stageIndex: 1,
    kcs: [
      kc("cipher-table", "字符表换算", "按字符表把编号逐位换成字符，读出可辨认的单词。", allParts),
      kc("shift-inference", "位移反推", "用已知开头字母反推整张字符表移动了几格。", allParts),
      kc(
        "known-plaintext",
        "已知明文核对",
        "拿截获记录里的已知前缀核对结果，而不是接受第一版。",
        allParts,
      ),
    ],
  },
  {
    stageIndex: 2,
    kcs: [
      kc("bit-grouping", "分组边界", "选出能让空格稳定出现的位宽，把连续 0/1 切成字符。", allParts),
      kc("bit-offset", "起始偏移", "跳过开头混入的噪声位，让分组从正确位置开始。", allParts),
      kc("bit-order", "位序", "判断每组内高位在前还是低位在前，读出正确字符。", allParts),
    ],
  },
  {
    stageIndex: 3,
    kcs: [
      kc("bmp-header", "文件头字段", "从 BMP 文件头读出宽度、有符号高度和像素起点。", allParts),
      kc("channel-order", "通道顺序", "分清 BGR 与 RGB，让猫的颜色不失真。", allParts),
      kc("row-order", "行序翻转", "按高度符号决定是否翻转行序，让画面正立。", allParts),
    ],
  },
  {
    stageIndex: 4,
    kcs: [
      kc(
        "decoder-matching",
        "读法匹配",
        "按内容判断无名文件该用文字、图像还是声音来读。",
        fileDecoder,
      ),
      kc("text-artifact", "文本产物", "用文字读法还原出一句完整可辨认的话。", partSuffix("-text")),
      kc("image-artifact", "图像产物", "用图像读法还原出能认出的画面。", partSuffix("-pixels")),
      kc("audio-artifact", "音频产物", "用声音读法取出可辨认的旋律采样。", partSuffix("-audio")),
    ],
  },
  {
    stageIndex: 5,
    kcs: [
      kc("bit-plane", "位平面", "在 X 光视图下找到承载密文的最低位平面。", allParts),
      kc("hidden-channel", "藏密通道", "对比 RGB 三个通道，定位真正藏着密文的那一个。", allParts),
      kc(
        "bitstream-extraction",
        "位流提取",
        "按 [R,G,B] 取最低位，读长度前缀还原完整密文。",
        allParts,
      ),
    ],
  },
  {
    stageIndex: 6,
    kcs: [
      kc(
        "pixel-offset-repair",
        "像素起点",
        "改对文件头记录的像素起点，去掉顶部杂色。",
        partIds("repair-0"),
      ),
      kc(
        "channel-repair",
        "通道修复",
        "改对 BGR 与 RGB 的顺序，让三只猫颜色正常。",
        partIds("repair-1"),
      ),
      kc(
        "signed-height",
        "有符号高度",
        "用有符号高度判断行序，修正倒挂的画面。",
        partIds("repair-2"),
      ),
      kc(
        "rule-reuse",
        "规则复用",
        "让同一份 decode 规则批量修复三张猫图，而不是逐张修改。",
        allParts,
      ),
    ],
  },
];

export const stages: readonly StageKnowledgeClaim[] = rules;

function clip(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 60 ? `${flat.slice(0, 59)}…` : flat;
}

function statusOf(parts: readonly PartCheck[]): KcEvidence["status"] {
  const passed = parts.filter((part) => part.ok).length;
  if (passed === parts.length) return "demonstrated";
  return passed === 0 ? "missing" : "partial";
}

function describe(parts: readonly PartCheck[]): string {
  const passed = parts.filter((part) => part.ok).length;
  const head = `${passed} / ${parts.length} 项通过`;
  const failed = parts.find((part) => !part.ok);
  const reason = failed?.detail ? clip(failed.detail) : "";
  return reason ? `${head}：${reason}` : head;
}

function evidenceOf(item: MatchingKc, parts: readonly PartCheck[]): KcEvidence {
  const mapped = parts.filter((part) => item.matches(part));
  if (mapped.length === 0) {
    return { kc: item.id, label: item.label, status: "missing", detail: "本项没有判题记录" };
  }
  return { kc: item.id, label: item.label, status: statusOf(mapped), detail: describe(mapped) };
}

function verdictOf(item: MatchingKc, passed: boolean): KcEvidence {
  return {
    kc: item.id,
    label: item.label,
    status: passed ? "demonstrated" : "missing",
    detail: passed ? "整关通过" : "整关未通过，暂无分项",
  };
}

function evidenceFor(stageIndex: number, judgment: JudgeView): KcEvidence[] {
  const rule = rules.find((entry) => entry.stageIndex === stageIndex);
  if (!rule) return [];
  const parts = partChecks(judgment.testSummary) ?? [];
  if (parts.length === 0) {
    return rule.kcs.map((item) => verdictOf(item, judgment.passed));
  }
  return rule.kcs.map((item) => evidenceOf(item, parts));
}

export const decodingKnowledge: KcCatalog = {
  labId: LAB,
  stages,
  evidenceFor,
};
