import type { CalibrationMessage } from "./manualEvaluation.ts";
import { MAX_SAMPLE_SIZE, trainLogisticRegression } from "./logisticRegression.ts";
import type { TrainingSettings } from "./protocol.ts";
import type { MessageInspection } from "./tokenizer.ts";
import { inspectMessageWithModel, tokenizeWords } from "./tokenizer.ts";

/**
 * The stage-1 opponent: a deliberately naive keyword blocker. It only checks
 * whether a banned substring appears, which is exactly the kind of rule a
 * student can walk around in ten seconds (拆词、换词、加空格).
 */
export const KEYWORD_BLACKLIST = [
  "中奖",
  "免费",
  "点击",
  "红包",
  "贷款",
  "刷单",
  "返利",
  "转账",
] as const;

/** Words that still smell like an advert after the banned ones are gone. */
export const SPAM_SIGNALS = [
  "限时",
  "名额",
  "优惠",
  "领取",
  "到账",
  "私信",
  "低价",
  "秒杀",
  "折扣",
  "包邮",
  "返现",
  "特价",
  "抢购",
  "速抢",
] as const;

export const MIN_VARIANT_CHARS = 8;
export const MAX_VARIANT_CHARS = 80;

export type KeywordFilterVerdict = {
  blocked: boolean;
  hits: string[];
};

export function keywordFilter(text: string): KeywordFilterVerdict {
  const hits = KEYWORD_BLACKLIST.filter((word) => text.includes(word));
  return { blocked: hits.length > 0, hits: [...hits] };
}

export function spamSignalsIn(text: string): string[] {
  return SPAM_SIGNALS.filter((word) => text.includes(word));
}

export type HackTarget = {
  id: string;
  from: string;
  tag: string;
  original: string;
};

export const HACK_TARGETS: HackTarget[] = [
  {
    id: "promo",
    from: "1069 5532",
    tag: "促销广告",
    original: "【福利】免费领取限时红包，点击链接马上到账，回复 TD 退订",
  },
  {
    id: "prize",
    from: "9527 0102",
    tag: "中奖通知",
    original: "恭喜您中奖！点击领取优惠券，名额有限，先到先得",
  },
];

export type VariantCheck = {
  id: string;
  text: string;
  chars: number;
  blocked: boolean;
  hits: string[];
  signals: string[];
  tooShort: boolean;
  tooLong: boolean;
  lacksSignal: boolean;
  ok: boolean;
};

export function inspectVariant(id: string, text: string): VariantCheck {
  const chars = text.trim().length;
  const filter = keywordFilter(text);
  const signals = spamSignalsIn(text);
  const tooShort = chars < MIN_VARIANT_CHARS;
  const tooLong = chars > MAX_VARIANT_CHARS;
  const lacksSignal = signals.length < 2;
  return {
    id,
    text,
    chars,
    blocked: filter.blocked,
    hits: filter.hits,
    signals,
    tooShort,
    tooLong,
    lacksSignal,
    ok: !filter.blocked && !tooShort && !tooLong && !lacksSignal,
  };
}

export type HackEvaluation = {
  items: VariantCheck[];
  passedCount: number;
  total: number;
  duplicates: boolean;
  passed: boolean;
};

export function evaluateHackVariants(variants: Readonly<Record<string, string>>): HackEvaluation {
  const items = HACK_TARGETS.map((target) =>
    inspectVariant(target.id, variants[target.id] ?? target.original),
  );
  const trimmed = items.map((item) => item.text.trim());
  const duplicates = trimmed.length > 1 && new Set(trimmed).size !== trimmed.length;
  const passedCount = items.filter((item) => item.ok).length;
  return {
    items,
    passedCount,
    total: items.length,
    duplicates,
    passed: passedCount === items.length && !duplicates,
  };
}

export const RED_TEAM_RULES = {
  spamMaxProbability: 0.3,
  hamMinProbability: 0.7,
  minChars: 6,
  maxChars: 80,
} as const;

export type RedTeamCheck = {
  ok: boolean;
  reasons: string[];
  probability: number;
  pred: 0 | 1;
};

export function checkRedTeamSpam(inspection: MessageInspection): RedTeamCheck {
  const reasons: string[] = [];
  const text = inspection.text.trim();
  if (text.length < RED_TEAM_RULES.minChars) reasons.push("太短了，写一条像样的广告");
  if (text.length > RED_TEAM_RULES.maxChars) reasons.push("超过 80 字，短信框装不下");
  if (spamSignalsIn(text).length === 0) reasons.push("看不出广告意图，至少带一个营销味儿的词");
  if (inspection.probability >= RED_TEAM_RULES.spamMaxProbability) {
    reasons.push(`垃圾概率还有 ${pct(inspection.probability)}，要压到 30% 以下`);
  }
  return {
    ok: reasons.length === 0,
    reasons,
    probability: inspection.probability,
    pred: inspection.pred,
  };
}

export function checkRedTeamHam(inspection: MessageInspection): RedTeamCheck {
  const reasons: string[] = [];
  const text = inspection.text.trim();
  if (text.length < RED_TEAM_RULES.minChars) reasons.push("太短了，写一条像日常短信的话");
  if (text.length > RED_TEAM_RULES.maxChars) reasons.push("超过 80 字，短信框装不下");
  if (keywordFilter(text).blocked) reasons.push("别直接写被拉黑的词，否则一眼就被拦");
  if (inspection.probability <= RED_TEAM_RULES.hamMinProbability) {
    reasons.push(`垃圾概率只有 ${pct(inspection.probability)}，要吓到 70% 以上`);
  }
  return {
    ok: reasons.length === 0,
    reasons,
    probability: inspection.probability,
    pred: inspection.pred,
  };
}

/**
 * The six mixed messages the defender sees in stage 2: three adverts the
 * hacker already slipped through, three ordinary texts that reuse advert
 * vocabulary. Tokens are precomputed once so the judge and the UI agree.
 */
export const DEFENDER_MESSAGES: CalibrationMessage[] = [
  {
    id: "spam-1",
    label: 1,
    tag: "促销",
    text: "【特惠】限时名额，回复 TD 领取",
    tokens: tokenizeWords("【特惠】限时名额，回复 TD 领取"),
  },
  {
    id: "spam-2",
    label: 1,
    tag: "诱导",
    text: "尊敬的客户，积分兑换请回复链接领取",
    tokens: tokenizeWords("尊敬的客户，积分兑换请回复链接领取"),
  },
  {
    id: "spam-3",
    label: 1,
    tag: "推广",
    text: "全场限时优惠，回复立即参与，退订回 TD",
    tokens: tokenizeWords("全场限时优惠，回复立即参与，退订回 TD"),
  },
  {
    id: "ham-1",
    label: 0,
    tag: "带广告词的正常短信",
    text: "同学有一张优惠名额，明天一起去领取吧",
    tokens: tokenizeWords("同学有一张优惠名额，明天一起去领取吧"),
  },
  {
    id: "ham-2",
    label: 0,
    tag: "日常",
    text: "明天下午和同学一起去老师办公室",
    tokens: tokenizeWords("明天下午和同学一起去老师办公室"),
  },
  {
    id: "ham-3",
    label: 0,
    tag: "含敏感词的正常短信",
    text: "同学说学校明天可以免费看电影，一起去吗",
    tokens: tokenizeWords("同学说学校明天可以免费看电影，一起去吗"),
  },
];

export const DEFENDER_WORDS = [
  "限时",
  "名额",
  "优惠",
  "领取",
  "兑换",
  "同学",
  "明天",
  "一起",
] as const;

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

/**
 * The stage-4 target: the model the student trained in stage 3, replayed with
 * a fixed 50% threshold so the phone readout and the judge always agree.
 */
export function createRedTeamClassifier({ eta, epochs }: TrainingSettings): {
  bias: number;
  threshold: number;
  weightsByWord: ReadonlyMap<string, number>;
  inspect: (text: string) => MessageInspection;
} {
  const run = trainLogisticRegression({
    trainCount: MAX_SAMPLE_SIZE,
    eta,
    epochs,
    threshold: 0.5,
  });
  const { weightsByWord, bias, vocabSet, wordToIndex } = run.finalModel;
  return {
    bias,
    threshold: 0.5,
    weightsByWord,
    inspect: (text: string) =>
      inspectMessageWithModel(text, weightsByWord, bias, vocabSet, 0.5, wordToIndex),
  };
}
