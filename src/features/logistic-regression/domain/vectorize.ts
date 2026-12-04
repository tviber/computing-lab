import type { CorpusMessage } from "./corpus.ts";
import { binaryLogLoss, clampThreshold, MAX_THRESHOLD, MIN_THRESHOLD, sigmoid } from "./math.ts";

export type WordWeightEntry = {
  word: string;
  weight: number;
  df: number;
};

export type ClassificationMetrics = {
  total: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  loss: number;
  oovRate: number;
};

export type VectorizedMessage = {
  id: number;
  label: 0 | 1;
  text: string;
  tokens: string[];
  activeIds: number[];
  oovWords: string[];
};

export type MessagePrediction = {
  id: number;
  label: 0 | 1;
  text: string;
  tokens: string[];
  probability: number;
  rawZ: number;
  pred: 0 | 1;
  bucket: "tp" | "fp" | "tn" | "fn";
  oovWords: string[];
  tokenCount: number;
};

export type TrainedModel = {
  vocab: string[];
  vocabSet: Set<string>;
  wordToIndex: Map<string, number>;
  docFreq: Int32Array;
  weights: Float64Array;
  bias: number;
  weightsByWord: Map<string, number>;
};

export type ThresholdCurvePoint = {
  threshold: number;
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
  fp: number;
  fn: number;
};

export function buildVocabFromTrain(trainMessages: readonly CorpusMessage[]): {
  vocab: string[];
  vocabSet: Set<string>;
  wordToIndex: Map<string, number>;
  docFreq: Int32Array;
} {
  const counts = new Map<string, number>();
  const seen = new Set<string>();
  for (let m = 0; m < trainMessages.length; m += 1) {
    seen.clear();
    const tokens = trainMessages[m].tokens;
    for (let t = 0; t < tokens.length; t += 1) {
      const tok = tokens[t];
      if (seen.has(tok)) continue;
      seen.add(tok);
      counts.set(tok, (counts.get(tok) ?? 0) + 1);
    }
  }
  const vocab = Array.from(counts.keys()).sort();
  const vocabSet = new Set(vocab);
  const wordToIndex = new Map<string, number>();
  const docFreq = new Int32Array(vocab.length);
  for (let i = 0; i < vocab.length; i++) {
    const word = vocab[i];
    wordToIndex.set(word, i);
    docFreq[i] = counts.get(word) ?? 0;
  }
  return { vocab, vocabSet, wordToIndex, docFreq };
}

export function vectorizeMessages(
  messages: readonly CorpusMessage[],
  wordToIndex: ReadonlyMap<string, number>,
): VectorizedMessage[] {
  const seenStamp = new Int32Array(wordToIndex.size);
  const out = new Array<VectorizedMessage>(messages.length);
  for (let m = 0; m < messages.length; m += 1) {
    const msg = messages[m];
    const stamp = m + 1;
    const activeIds: number[] = [];
    const oovWords: string[] = [];
    const tokens = msg.tokens;
    for (let t = 0; t < tokens.length; t += 1) {
      const tok = tokens[t];
      const idx = wordToIndex.get(tok);
      if (idx === undefined) {
        oovWords.push(tok);
        continue;
      }
      if (seenStamp[idx] !== stamp) {
        seenStamp[idx] = stamp;
        activeIds.push(idx);
      }
    }
    out[m] = {
      id: msg.id,
      label: msg.label,
      text: msg.text,
      tokens: msg.tokens,
      activeIds,
      oovWords,
    };
  }
  return out;
}

function bucketOf(label: 0 | 1, pred: 0 | 1): "tp" | "fp" | "tn" | "fn" {
  if (label === 1 && pred === 1) return "tp";
  if (label === 0 && pred === 1) return "fp";
  if (label === 0 && pred === 0) return "tn";
  return "fn";
}

function computeMetricsFromPredictions(
  preds: readonly MessagePrediction[],
  threshold = 0.5,
): ClassificationMetrics {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let totalLoss = 0;
  let oovCount = 0;
  let tokenTotal = 0;

  for (let i = 0; i < preds.length; i += 1) {
    const item = preds[i];
    totalLoss += binaryLogLoss(item.label, item.probability);
    oovCount += item.oovWords.length;
    tokenTotal += item.tokenCount;
    const pred: 0 | 1 = item.probability >= threshold ? 1 : 0;
    if (item.label === 1 && pred === 1) tp++;
    else if (item.label === 0 && pred === 1) fp++;
    else if (item.label === 0 && pred === 0) tn++;
    else fn++;
  }

  const total = preds.length;
  const accuracy = total > 0 ? (tp + tn) / total : 0;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    total,
    tp,
    fp,
    tn,
    fn,
    accuracy,
    precision,
    recall,
    f1,
    loss: total > 0 ? totalLoss / total : 0,
    oovRate: tokenTotal > 0 ? oovCount / tokenTotal : 0,
  };
}

export function rethresholdPredictions(
  predictions: readonly MessagePrediction[],
  threshold: number,
): { predictions: MessagePrediction[]; metrics: ClassificationMetrics } {
  const safeThreshold = clampThreshold(threshold);
  const next = predictions.map((item) => {
    const pred: 0 | 1 = item.probability >= safeThreshold ? 1 : 0;
    return {
      ...item,
      pred,
      bucket: bucketOf(item.label, pred),
    };
  });
  return {
    predictions: next,
    metrics: computeMetricsFromPredictions(next, safeThreshold),
  };
}

function prepareSortedProbs(predictions: readonly MessagePrediction[]): {
  sorted: { probability: number; label: 0 | 1 }[];
  totalPos: number;
  totalNeg: number;
} {
  const n = predictions.length;
  const sorted = new Array<{ probability: number; label: 0 | 1 }>(n);
  let totalPos = 0;
  let totalNeg = 0;
  for (let i = 0; i < n; i += 1) {
    const item = predictions[i];
    sorted[i] = { probability: item.probability, label: item.label };
    if (item.label === 1) totalPos += 1;
    else totalNeg += 1;
  }
  sorted.sort((a, b) => b.probability - a.probability);
  return { sorted, totalPos, totalNeg };
}

export function sweepThresholds(predictions: readonly MessagePrediction[]): ThresholdCurvePoint[] {
  const total = predictions.length;
  const { sorted, totalPos, totalNeg } = prepareSortedProbs(predictions);
  const points = new Array<ThresholdCurvePoint>(19);
  let cursor = 0;
  let tp = 0;
  let fp = 0;

  // Sweep descending from 0.95 to 0.05 in O(N + T), zero Math.log calls
  for (let idx = 18; idx >= 0; idx -= 1) {
    const threshold = (5 + idx * 5) / 100;
    while (cursor < total && sorted[cursor].probability >= threshold) {
      if (sorted[cursor].label === 1) tp += 1;
      else fp += 1;
      cursor += 1;
    }
    const fn = totalPos - tp;
    const tn = totalNeg - fp;
    const accuracy = total > 0 ? (tp + tn) / total : 0;
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    points[idx] = { threshold, precision, recall, f1, accuracy, fp, fn };
  }
  return points;
}

export function selectExperienceThreshold(predictions: readonly MessagePrediction[]): number {
  const total = predictions.length;
  if (total === 0) return 0.5;
  const { sorted, totalPos } = prepareSortedProbs(predictions);
  const minPct = Math.round(MIN_THRESHOLD * 100);
  const maxPct = Math.round(MAX_THRESHOLD * 100);

  let cursor = 0;
  let tp = 0;
  let fp = 0;
  let bestThreshold = 0.5;
  let bestF1 = -1;

  for (let percent = maxPct; percent >= minPct; percent -= 1) {
    const threshold = percent / 100;
    while (cursor < total && sorted[cursor].probability >= threshold) {
      if (sorted[cursor].label === 1) tp += 1;
      else fp += 1;
      cursor += 1;
    }
    const fn = totalPos - tp;
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    if (
      f1 > bestF1 ||
      (f1 === bestF1 && Math.abs(threshold - 0.5) < Math.abs(bestThreshold - 0.5))
    ) {
      bestThreshold = threshold;
      bestF1 = f1;
    }
  }
  return bestThreshold;
}

export function evaluateVecMetrics(
  vecSet: readonly VectorizedMessage[],
  weights: Float64Array,
  bias: number,
  threshold: number,
): ClassificationMetrics {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let totalLoss = 0;
  let oovCount = 0;
  let tokenTotal = 0;

  for (let i = 0; i < vecSet.length; i += 1) {
    const msg = vecSet[i];
    let z = bias;
    const ids = msg.activeIds;
    for (let k = 0; k < ids.length; k += 1) z += weights[ids[k]];
    const p = sigmoid(z);
    totalLoss += binaryLogLoss(msg.label, p);
    oovCount += msg.oovWords.length;
    tokenTotal += msg.tokens.length;
    const pred: 0 | 1 = p >= threshold ? 1 : 0;
    if (msg.label === 1 && pred === 1) tp++;
    else if (msg.label === 0 && pred === 1) fp++;
    else if (msg.label === 0 && pred === 0) tn++;
    else fn++;
  }

  const total = vecSet.length;
  const accuracy = total > 0 ? (tp + tn) / total : 0;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    total,
    tp,
    fp,
    tn,
    fn,
    accuracy,
    precision,
    recall,
    f1,
    loss: total > 0 ? totalLoss / total : 0,
    oovRate: tokenTotal > 0 ? oovCount / tokenTotal : 0,
  };
}

export function evaluateVecSet(
  vecSet: readonly VectorizedMessage[],
  weights: Float64Array,
  bias: number,
  threshold: number,
): { predictions: MessagePrediction[]; metrics: ClassificationMetrics } {
  const total = vecSet.length;
  const predictions = new Array<MessagePrediction>(total);
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let totalLoss = 0;
  let oovCount = 0;
  let tokenTotal = 0;

  for (let idx = 0; idx < total; idx += 1) {
    const msg = vecSet[idx];
    let z = bias;
    const ids = msg.activeIds;
    for (let i = 0; i < ids.length; i += 1) z += weights[ids[i]];
    const probability = sigmoid(z);
    const pred: 0 | 1 = probability >= threshold ? 1 : 0;
    totalLoss += binaryLogLoss(msg.label, probability);
    oovCount += msg.oovWords.length;
    tokenTotal += msg.tokens.length;
    if (msg.label === 1 && pred === 1) tp++;
    else if (msg.label === 0 && pred === 1) fp++;
    else if (msg.label === 0 && pred === 0) tn++;
    else fn++;
    predictions[idx] = {
      id: msg.id,
      label: msg.label,
      text: msg.text,
      tokens: msg.tokens,
      probability,
      rawZ: z,
      pred,
      bucket: bucketOf(msg.label, pred),
      oovWords: msg.oovWords,
      tokenCount: msg.tokens.length,
    };
  }

  const accuracy = total > 0 ? (tp + tn) / total : 0;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    predictions,
    metrics: {
      total,
      tp,
      fp,
      tn,
      fn,
      accuracy,
      precision,
      recall,
      f1,
      loss: total > 0 ? totalLoss / total : 0,
      oovRate: tokenTotal > 0 ? oovCount / tokenTotal : 0,
    },
  };
}

export function extractTopWords(
  vocab: readonly string[],
  weights: Float64Array,
  docFreq: Int32Array,
  topN = 10,
): { topSpam: WordWeightEntry[]; topHam: WordWeightEntry[] } {
  if (topN <= 0) return { topSpam: [], topHam: [] };
  const topSpam: WordWeightEntry[] = [];
  const topHam: WordWeightEntry[] = [];
  let minSpam = 0.001;
  let maxHam = -0.001;

  for (let i = 0; i < vocab.length; i += 1) {
    const w = weights[i];
    if (w > minSpam) {
      const entry: WordWeightEntry = { word: vocab[i], weight: w, df: docFreq[i] };
      let pos = topSpam.length;
      while (pos > 0 && topSpam[pos - 1].weight < w) pos -= 1;
      if (pos < topN) {
        topSpam.splice(pos, 0, entry);
        if (topSpam.length > topN) topSpam.pop();
        if (topSpam.length === topN) minSpam = topSpam[topN - 1].weight;
      }
    } else if (w < maxHam) {
      const entry: WordWeightEntry = { word: vocab[i], weight: w, df: docFreq[i] };
      let pos = topHam.length;
      while (pos > 0 && topHam[pos - 1].weight > w) pos -= 1;
      if (pos < topN) {
        topHam.splice(pos, 0, entry);
        if (topHam.length > topN) topHam.pop();
        if (topHam.length === topN) maxHam = topHam[topN - 1].weight;
      }
    }
  }
  return { topSpam, topHam };
}
