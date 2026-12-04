import { CN_LEXICON } from "./cnLexicon.ts";

export type RawTokenStatus = "kept" | "duplicate" | "filtered" | "oov";

export type TokenItem = {
  text: string;
  status: RawTokenStatus;
  vocabIndex: number | null;
  note: string;
};

export type ScoreTerm = {
  kind: "bias" | "token";
  word: string;
  weight: number;
  cumulativeZ: number;
};

export type MessageInspection = {
  text: string;
  tokens: TokenItem[];
  keptWords: string[];
  duplicateWords: string[];
  oovWords: string[];
  filteredTokens: string[];
  terms: ScoreTerm[];
  bias: number;
  rawZ: number;
  probability: number;
  pred: 0 | 1;
};

const CJK_START = 0x4e00;
const CJK_END = 0x9fff;
const CJK_SPAN = CJK_END - CJK_START + 1;

let lexiconSetCache: Set<string> | null = null;
let firstCharMaxLenTable: Uint8Array | null = null;

function ensureLexicon(): { set: Set<string>; maxLenTable: Uint8Array } {
  if (!lexiconSetCache || !firstCharMaxLenTable) {
    const set = new Set<string>();
    const table = new Uint8Array(CJK_SPAN);
    for (let i = 0; i < CN_LEXICON.length; i += 1) {
      const w = CN_LEXICON[i];
      set.add(w);
      const len = w.length;
      if (len >= 2) {
        const ch = w.charCodeAt(0) - CJK_START;
        if (ch >= 0 && ch < CJK_SPAN && len > table[ch]) table[ch] = len;
      }
    }
    lexiconSetCache = set;
    firstCharMaxLenTable = table;
  }
  return { set: lexiconSetCache, maxLenTable: firstCharMaxLenTable };
}

function isAsciiWordCode(c: number): boolean {
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
}

function isWhitespaceCode(c: number): boolean {
  return (
    c === 32 ||
    c === 9 ||
    c === 10 ||
    c === 13 ||
    c === 12 ||
    c === 11 ||
    c === 160 ||
    c === 0x3000 ||
    c === 0xfeff
  );
}

function stableSigmoid(z: number): number {
  if (z >= 35) return 1;
  if (z <= -35) return 0;
  return 1 / (1 + Math.exp(-z));
}

function segmentPiecewise(text: string): { raw: string; isWord: boolean }[] {
  const { set, maxLenTable } = ensureLexicon();
  const out: { raw: string; isWord: boolean }[] = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    const c = text.charCodeAt(i);
    if (isWhitespaceCode(c)) {
      i += 1;
      while (i < n && isWhitespaceCode(text.charCodeAt(i))) i += 1;
      continue;
    }
    if (isAsciiWordCode(c)) {
      const start = i;
      i += 1;
      while (i < n && isAsciiWordCode(text.charCodeAt(i))) i += 1;
      out.push({ raw: text.slice(start, i), isWord: true });
      continue;
    }
    if (c >= CJK_START && c <= CJK_END) {
      const maxLen = maxLenTable[c - CJK_START];
      if (maxLen > 0) {
        const upper = maxLen < n - i ? maxLen : n - i;
        let matchedLen = 1;
        for (let len = upper; len >= 2; len -= 1) {
          if (set.has(text.slice(i, i + len))) {
            matchedLen = len;
            break;
          }
        }
        out.push({ raw: text.slice(i, i + matchedLen), isWord: true });
        i += matchedLen;
      } else {
        out.push({ raw: text[i], isWord: true });
        i += 1;
      }
      continue;
    }
    out.push({ raw: text[i], isWord: false });
    i += 1;
  }
  return out;
}

export function tokenizeWords(text: string): string[] {
  const { set, maxLenTable } = ensureLexicon();
  const words: string[] = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    const c = text.charCodeAt(i);
    if (isWhitespaceCode(c)) {
      i += 1;
      while (i < n && isWhitespaceCode(text.charCodeAt(i))) i += 1;
      continue;
    }
    if (isAsciiWordCode(c)) {
      const start = i;
      i += 1;
      while (i < n && isAsciiWordCode(text.charCodeAt(i))) i += 1;
      words.push(text.slice(start, i));
      continue;
    }
    if (c >= CJK_START && c <= CJK_END) {
      const maxLen = maxLenTable[c - CJK_START];
      if (maxLen > 0) {
        const upper = maxLen < n - i ? maxLen : n - i;
        let matchedLen = 1;
        for (let len = upper; len >= 2; len -= 1) {
          const cand = text.slice(i, i + len);
          if (set.has(cand)) {
            words.push(cand);
            matchedLen = len;
            break;
          }
        }
        if (matchedLen === 1) words.push(text[i]);
        i += matchedLen;
      } else {
        words.push(text[i]);
        i += 1;
      }
      continue;
    }
    i += 1;
  }
  return words;
}

function tagSegments(
  segments: readonly { raw: string; isWord: boolean }[],
  trainVocab: ReadonlySet<string>,
  wordToIndex?: ReadonlyMap<string, number>,
): TokenItem[] {
  const seenInMessage = new Set<string>();
  const tokens: TokenItem[] = [];

  for (const seg of segments) {
    if (!seg.isWord) {
      tokens.push({
        text: seg.raw,
        status: "filtered",
        vocabIndex: null,
        note: "程序会忽略这个标点或符号。",
      });
      continue;
    }
    if (!trainVocab.has(seg.raw)) {
      tokens.push({
        text: seg.raw,
        status: "oov",
        vocabIndex: null,
        note: "训练词表里没有这个词，所以这个词不参与计算。",
      });
      continue;
    }
    const idx = wordToIndex?.get(seg.raw) ?? null;
    if (seenInMessage.has(seg.raw)) {
      tokens.push({
        text: seg.raw,
        status: "duplicate",
        vocabIndex: idx,
        note: "这个词在本条短信中已经出现过，对应位置仍记为 1，不会累加。",
      });
      continue;
    }
    seenInMessage.add(seg.raw);
    tokens.push({
      text: seg.raw,
      status: "kept",
      vocabIndex: idx,
      note: "这个词在词表中，也是它在本条短信中第一次出现。程序把对应位置记为 1。",
    });
  }

  return tokens;
}

function analyzeTokens(
  text: string,
  trainVocab: ReadonlySet<string>,
  wordToIndex?: ReadonlyMap<string, number>,
): TokenItem[] {
  return tagSegments(segmentPiecewise(text.trim()), trainVocab, wordToIndex);
}

function buildInspectionFromTokens(
  text: string,
  tokens: TokenItem[],
  weightsByWord: ReadonlyMap<string, number>,
  bias: number,
  threshold: number,
): MessageInspection {
  const keptWords: string[] = [];
  const duplicateWords: string[] = [];
  const oovWords: string[] = [];
  const filteredTokens: string[] = [];

  for (const tok of tokens) {
    if (tok.status === "kept") keptWords.push(tok.text);
    else if (tok.status === "duplicate") duplicateWords.push(tok.text);
    else if (tok.status === "oov") oovWords.push(tok.text);
    else filteredTokens.push(tok.text);
  }

  let runningZ = bias;
  const terms: ScoreTerm[] = [
    {
      kind: "bias",
      word: "基准偏置 b",
      weight: bias,
      cumulativeZ: runningZ,
    },
  ];

  const activeSorted = [...keptWords]
    .map((word) => ({ word, weight: weightsByWord.get(word) ?? 0 }))
    .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));

  for (const item of activeSorted) {
    runningZ += item.weight;
    terms.push({
      kind: "token",
      word: item.word,
      weight: item.weight,
      cumulativeZ: runningZ,
    });
  }

  const probability = stableSigmoid(runningZ);
  return {
    text,
    tokens,
    keptWords,
    duplicateWords,
    oovWords,
    filteredTokens,
    terms,
    bias,
    rawZ: runningZ,
    probability,
    pred: probability >= threshold ? 1 : 0,
  };
}

export function inspectMessageWithModel(
  text: string,
  weightsByWord: ReadonlyMap<string, number>,
  bias: number,
  trainVocab: ReadonlySet<string>,
  threshold = 0.5,
  wordToIndex?: ReadonlyMap<string, number>,
): MessageInspection {
  const tokens = analyzeTokens(text, trainVocab, wordToIndex);
  return buildInspectionFromTokens(text, tokens, weightsByWord, bias, threshold);
}

function arrayEquals(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function inspectCorpusMessageWithModel(
  msg: { text: string; tokens: readonly string[] },
  weightsByWord: ReadonlyMap<string, number>,
  bias: number,
  trainVocab: ReadonlySet<string>,
  threshold = 0.5,
  wordToIndex?: ReadonlyMap<string, number>,
): MessageInspection {
  const textTokens = analyzeTokens(msg.text, trainVocab, wordToIndex);
  const textWords = textTokens.filter((t) => t.status !== "filtered").map((t) => t.text);
  const tokens = arrayEquals(textWords, msg.tokens)
    ? textTokens
    : tagSegments(
        msg.tokens.map((w) => ({ raw: w, isWord: true })),
        trainVocab,
        wordToIndex,
      );
  return buildInspectionFromTokens(msg.text, tokens, weightsByWord, bias, threshold);
}
