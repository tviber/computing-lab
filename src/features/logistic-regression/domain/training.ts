import { getPublicCorpus, type CorpusMessage } from "./corpus.ts";
import {
  alwaysZeroBaseline,
  binaryLogLoss,
  clamp,
  clampEpochs,
  clampEta,
  clampThreshold,
  MAX_SAMPLE_SIZE,
  MIN_SAMPLE_SIZE,
  sigmoid,
} from "./math.ts";
import {
  buildVocabFromTrain,
  evaluateVecMetrics,
  evaluateVecSet,
  extractTopWords,
  vectorizeMessages,
  type ClassificationMetrics,
  type MessagePrediction,
  type TrainedModel,
  type VectorizedMessage,
  type WordWeightEntry,
} from "./vectorize.ts";

const DEFAULT_TRAIN_SEED = 2026;

export type EpochSnapshot = {
  epoch: number;
  trainLoss: number;
  valLoss: number;
  trainAcc: number;
  valMetrics: ClassificationMetrics;
  bias: number;
  topSpam: WordWeightEntry[];
  topHam: WordWeightEntry[];
};

export type IntraEpochPoint = {
  checkpointIndex: number;
  epochFloat: number;
  sgdValLoss: number;
  sampleLabel: 0 | 1;
};

export type BgdEpochPoint = {
  epoch: number;
  bgdTrainLoss: number;
  bgdValLoss: number;
};

export type TrainingRun = {
  trainCount: number;
  eta: number;
  epochs: number;
  threshold: number;
  seed: number;
  vocabSize: number;
  baselineAcc: number;
  trainSpamRate: number;
  epochsHistory: EpochSnapshot[];
  intraEpochTrace: IntraEpochPoint[];
  bgdHistory: BgdEpochPoint[];
  finalModel: TrainedModel;
  valPredictions: MessagePrediction[];
  finalMetrics: ClassificationMetrics;
};

export type TrainingOptions = {
  trainMessages?: readonly CorpusMessage[];
  valMessages?: readonly CorpusMessage[];
  trainCount?: number;
  eta: number;
  epochs: number;
  threshold?: number;
  seed?: number;
  shuffleEpochs?: boolean;
  includeTrace?: boolean;
  includeBgd?: boolean;
  topWordsCount?: number;
  recordHistory?: boolean;

  sampleUpdate?: (
    weights: Float64Array,
    bias: number,
    ids: readonly number[],
    label: 0 | 1,
    eta: number,
    probability: number,
  ) => number;
};

type CsrSplit = {
  offsets: Int32Array;
  indices: Int32Array;
  labels: Uint8Array;
  count: number;
};

type PreparedPublicSplit = {
  vocab: string[];
  vocabSet: Set<string>;
  wordToIndex: Map<string, number>;
  docFreq: Int32Array;
  trainVecs: VectorizedMessage[];
  valVecs: VectorizedMessage[];
  trainCsr: CsrSplit;
  valCsr: CsrSplit;
  trainSpamRate: number;
  valBaselineAcc: number;
};

function buildCsr(vecs: readonly VectorizedMessage[]): CsrSplit {
  const count = vecs.length;
  const offsets = new Int32Array(count + 1);
  const labels = new Uint8Array(count);
  let total = 0;
  for (let i = 0; i < count; i += 1) {
    offsets[i] = total;
    labels[i] = vecs[i].label;
    total += vecs[i].activeIds.length;
  }
  offsets[count] = total;
  const indices = new Int32Array(total);
  let pos = 0;
  for (let i = 0; i < count; i += 1) {
    const ids = vecs[i].activeIds;
    for (let k = 0; k < ids.length; k += 1) {
      indices[pos++] = ids[k];
    }
  }
  return { offsets, indices, labels, count };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleOrder(order: Int32Array, rng: () => number): void {
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
  }
}

const publicSplitCache = new Map<number, PreparedPublicSplit>();
const publicRunCache = new Map<string, TrainingRun>();

function getPreparedPublicSplit(trainCount: number): PreparedPublicSplit {
  const cached = publicSplitCache.get(trainCount);
  if (cached) return cached;
  const pub = getPublicCorpus();
  const trainSlice = pub.train.slice(0, trainCount);
  const { vocab, vocabSet, wordToIndex, docFreq } = buildVocabFromTrain(trainSlice);
  const trainVecs = vectorizeMessages(trainSlice, wordToIndex);
  const valVecs = vectorizeMessages(pub.val, wordToIndex);
  let spam = 0;
  for (let i = 0; i < trainVecs.length; i += 1) {
    if (trainVecs[i].label === 1) spam += 1;
  }
  const prepared: PreparedPublicSplit = {
    vocab,
    vocabSet,
    wordToIndex,
    docFreq,
    trainVecs,
    valVecs,
    trainCsr: buildCsr(trainVecs),
    valCsr: buildCsr(valVecs),
    trainSpamRate: trainVecs.length > 0 ? spam / trainVecs.length : 0,
    valBaselineAcc: alwaysZeroBaseline(pub.val),
  };
  if (publicSplitCache.size >= 32) {
    const oldest = publicSplitCache.keys().next().value;
    if (oldest !== undefined) publicSplitCache.delete(oldest);
  }
  publicSplitCache.set(trainCount, prepared);
  return prepared;
}

function evalCsrLossAndAcc(
  csr: CsrSplit,
  w: Float64Array,
  b: number,
  threshold: number,
): { loss: number; acc: number } {
  const { offsets, indices, labels, count } = csr;
  let lossSum = 0;
  let correct = 0;
  for (let i = 0; i < count; i += 1) {
    let z = b;
    const start = offsets[i];
    const end = offsets[i + 1];
    for (let k = start; k < end; k += 1) z += w[indices[k]];
    const p = sigmoid(z);
    const label = labels[i] as 0 | 1;
    lossSum += binaryLogLoss(label, p);
    if ((p >= threshold ? 1 : 0) === label) correct += 1;
  }
  return {
    loss: count > 0 ? lossSum / count : 0,
    acc: count > 0 ? correct / count : 0,
  };
}

export function trainLogisticRegression(options: TrainingOptions): TrainingRun {
  const usesCustomCorpus = Boolean(options.trainMessages || options.valMessages);
  const pub = usesCustomCorpus ? null : getPublicCorpus();
  const fullTrain = options.trainMessages ?? pub!.train;
  const valMessages = options.valMessages ?? pub!.val;

  const trainCount = clamp(
    Math.round(options.trainCount ?? fullTrain.length),
    Math.min(MIN_SAMPLE_SIZE, fullTrain.length),
    fullTrain.length,
  );
  const eta = clampEta(options.eta);
  const epochs = clampEpochs(options.epochs);
  const threshold = clampThreshold(options.threshold ?? 0.5);
  const seed = Number.isFinite(options.seed) ? Math.trunc(options.seed!) : DEFAULT_TRAIN_SEED;
  const shuffleEpochs = options.shuffleEpochs ?? true;
  const topWordsCount = options.topWordsCount ?? 10;
  const recordHistory = options.recordHistory ?? true;

  const cacheKey =
    !usesCustomCorpus && !options.sampleUpdate
      ? `${trainCount}|${eta}|${epochs}|${threshold}|${seed}|${shuffleEpochs ? 1 : 0}|${options.includeTrace ? 1 : 0}|${options.includeBgd ? 1 : 0}|${topWordsCount}|${recordHistory ? 1 : 0}`
      : null;
  if (cacheKey) {
    const cachedRun = publicRunCache.get(cacheKey);
    if (cachedRun) return cachedRun;
  }

  let vocab: string[];
  let vocabSet: Set<string>;
  let wordToIndex: Map<string, number>;
  let docFreq: Int32Array;
  let trainVecs: VectorizedMessage[];
  let valVecs: VectorizedMessage[];
  let trainCsr: CsrSplit;
  let valCsr: CsrSplit;
  let trainSpamRate: number;
  let baselineAcc: number;

  if (!usesCustomCorpus) {
    const prepared = getPreparedPublicSplit(trainCount);
    vocab = prepared.vocab;
    vocabSet = prepared.vocabSet;
    wordToIndex = prepared.wordToIndex;
    docFreq = prepared.docFreq;
    trainVecs = prepared.trainVecs;
    valVecs = prepared.valVecs;
    trainCsr = prepared.trainCsr;
    valCsr = prepared.valCsr;
    trainSpamRate = prepared.trainSpamRate;
    baselineAcc = prepared.valBaselineAcc;
  } else {
    const trainSlice = fullTrain.slice(0, trainCount);
    const built = buildVocabFromTrain(trainSlice);
    vocab = built.vocab;
    vocabSet = built.vocabSet;
    wordToIndex = built.wordToIndex;
    docFreq = built.docFreq;
    trainVecs = vectorizeMessages(trainSlice, wordToIndex);
    valVecs = vectorizeMessages(valMessages, wordToIndex);
    trainCsr = buildCsr(trainVecs);
    valCsr = buildCsr(valVecs);
    let spam = 0;
    for (let i = 0; i < trainVecs.length; i += 1) {
      if (trainVecs[i].label === 1) spam += 1;
    }
    trainSpamRate = trainVecs.length > 0 ? spam / trainVecs.length : 0;
    baselineAcc = alwaysZeroBaseline(valMessages);
  }

  const weights = new Float64Array(vocab.length);
  let bias = 0;

  const epochsHistory: EpochSnapshot[] = [];
  let trEval0Loss = Math.LN2;
  let valEval0Loss = Math.LN2;
  if (recordHistory || options.includeTrace) {
    const valMetrics0 = evaluateVecMetrics(valVecs, weights, bias, threshold);
    const trEval0 = evalCsrLossAndAcc(trainCsr, weights, bias, threshold);
    trEval0Loss = trEval0.loss;
    valEval0Loss = valMetrics0.loss;
    if (recordHistory) {
      epochsHistory.push({
        epoch: 0,
        trainLoss: trEval0.loss,
        valLoss: valMetrics0.loss,
        trainAcc: trEval0.acc,
        valMetrics: valMetrics0,
        bias,
        topSpam: [],
        topHam: [],
      });
    }
  }

  const intraEpochTrace: IntraEpochPoint[] = [];
  if (options.includeTrace) {
    intraEpochTrace.push({
      checkpointIndex: 0,
      epochFloat: 0,
      sgdValLoss: valEval0Loss,
      sampleLabel: 0,
    });
  }

  const checkpointsPerEpoch = 10;
  const traceEpochs = Math.min(3, epochs);
  let checkpointIdx = 1;
  const trainLen = trainCsr.count;
  const order = new Int32Array(trainLen);
  for (let i = 0; i < trainLen; i += 1) order[i] = i;
  const rng = mulberry32(seed);
  const { offsets: trOffsets, indices: trIndices, labels: trLabels } = trainCsr;
  let lastValEval: { predictions: MessagePrediction[]; metrics: ClassificationMetrics } | null =
    null;

  for (let epoch = 1; epoch <= epochs; epoch++) {
    if (shuffleEpochs) shuffleOrder(order, rng);
    const sampleStep = Math.max(1, Math.floor(trainLen / checkpointsPerEpoch));
    const customUpdate = options.sampleUpdate;

    if (!customUpdate) {
      for (let i = 0; i < trainLen; i += 1) {
        const idx = order[i];
        const start = trOffsets[idx];
        const end = trOffsets[idx + 1];
        let z = bias;
        for (let k = start; k < end; k += 1) z += weights[trIndices[k]];
        const p = sigmoid(z);
        const label = trLabels[idx];
        const step = eta * (p - label);
        for (let k = start; k < end; k += 1) weights[trIndices[k]] -= step;
        bias -= step;

        if (
          options.includeTrace &&
          epoch <= traceEpochs &&
          ((i + 1) % sampleStep === 0 || i === trainLen - 1)
        ) {
          const probe = evalCsrLossAndAcc(valCsr, weights, bias, threshold);
          intraEpochTrace.push({
            checkpointIndex: checkpointIdx++,
            epochFloat: Math.round((epoch - 1 + (i + 1) / trainLen) * 1000) / 1000,
            sgdValLoss: probe.loss,
            sampleLabel: label as 0 | 1,
          });
        }
      }
    } else {
      for (let i = 0; i < trainLen; i += 1) {
        const sample = trainVecs[order[i]];
        const ids = sample.activeIds;
        let z = bias;
        for (let k = 0; k < ids.length; k += 1) z += weights[ids[k]];
        const p = sigmoid(z);
        bias = customUpdate(weights, bias, ids, sample.label, eta, p);

        if (
          options.includeTrace &&
          epoch <= traceEpochs &&
          ((i + 1) % sampleStep === 0 || i === trainLen - 1)
        ) {
          const probe = evalCsrLossAndAcc(valCsr, weights, bias, threshold);
          intraEpochTrace.push({
            checkpointIndex: checkpointIdx++,
            epochFloat: Math.round((epoch - 1 + (i + 1) / trainLen) * 1000) / 1000,
            sgdValLoss: probe.loss,
            sampleLabel: sample.label,
          });
        }
      }
    }

    if (recordHistory) {
      const trEval = evalCsrLossAndAcc(trainCsr, weights, bias, threshold);
      let valMetrics: ClassificationMetrics;
      if (epoch === epochs) {
        lastValEval = evaluateVecSet(valVecs, weights, bias, threshold);
        valMetrics = lastValEval.metrics;
      } else {
        valMetrics = evaluateVecMetrics(valVecs, weights, bias, threshold);
      }
      const top = extractTopWords(vocab, weights, docFreq, topWordsCount);
      epochsHistory.push({
        epoch,
        trainLoss: trEval.loss,
        valLoss: valMetrics.loss,
        trainAcc: trEval.acc,
        valMetrics,
        bias,
        topSpam: top.topSpam,
        topHam: top.topHam,
      });
    }
  }

  const bgdHistory: BgdEpochPoint[] = [];
  if (options.includeBgd) {
    const bgdW = new Float64Array(vocab.length);
    let bgdB = 0;
    const gradW = new Float64Array(vocab.length);
    const tr0 = recordHistory
      ? { loss: trEval0Loss }
      : evalCsrLossAndAcc(trainCsr, bgdW, bgdB, threshold);
    const va0 = recordHistory
      ? { loss: valEval0Loss }
      : evalCsrLossAndAcc(valCsr, bgdW, bgdB, threshold);
    bgdHistory.push({ epoch: 0, bgdTrainLoss: tr0.loss, bgdValLoss: va0.loss });
    const invN = trainLen > 0 ? eta / trainLen : 0;

    for (let epoch = 1; epoch <= epochs; epoch++) {
      gradW.fill(0);
      let gradB = 0;
      for (let i = 0; i < trainLen; i += 1) {
        let z = bgdB;
        const start = trOffsets[i];
        const end = trOffsets[i + 1];
        for (let k = start; k < end; k += 1) z += bgdW[trIndices[k]];
        const err = sigmoid(z) - trLabels[i];
        for (let k = start; k < end; k += 1) gradW[trIndices[k]] += err;
        gradB += err;
      }
      for (let k = 0; k < bgdW.length; k += 1) {
        if (gradW[k] !== 0) bgdW[k] -= invN * gradW[k];
      }
      bgdB -= invN * gradB;
      const tr = evalCsrLossAndAcc(trainCsr, bgdW, bgdB, threshold);
      const va = evalCsrLossAndAcc(valCsr, bgdW, bgdB, threshold);
      bgdHistory.push({ epoch, bgdTrainLoss: tr.loss, bgdValLoss: va.loss });
    }
  }

  const finalEval = lastValEval ?? evaluateVecSet(valVecs, weights, bias, threshold);
  const weightsByWord = new Map<string, number>();
  for (let i = 0; i < vocab.length; i++) {
    weightsByWord.set(vocab[i], weights[i]);
  }

  const run: TrainingRun = {
    trainCount,
    eta,
    epochs,
    threshold,
    seed,
    vocabSize: vocab.length,
    baselineAcc,
    trainSpamRate,
    epochsHistory,
    intraEpochTrace,
    bgdHistory,
    finalModel: {
      vocab,
      vocabSet,
      wordToIndex,
      docFreq,
      weights,
      bias,
      weightsByWord,
    },
    valPredictions: finalEval.predictions,
    finalMetrics: finalEval.metrics,
  };

  if (cacheKey) {
    if (publicRunCache.size >= 32) {
      const oldest = publicRunCache.keys().next().value;
      if (oldest !== undefined) publicRunCache.delete(oldest);
    }
    publicRunCache.set(cacheKey, run);
  }
  return run;
}

export function singleUpdateDemo(
  predictedP: number,
  trueLabel: 0 | 1,
  eta: number,
): {
  loss: number;
  errorSignal: number;
  deltaW: number;
  direction: "up" | "down" | "zero";
} {
  const safeP = clamp(predictedP, 0.01, 0.99);
  const safeEta = clampEta(eta);
  const errorSignal = safeP - trueLabel;
  const deltaW = -safeEta * errorSignal;
  return {
    loss: binaryLogLoss(trueLabel, safeP),
    errorSignal,
    deltaW,
    direction: deltaW > 1e-6 ? "up" : deltaW < -1e-6 ? "down" : "zero",
  };
}

export function findTrainingExamplesForWord(
  word: string,
  trainCount = MAX_SAMPLE_SIZE,
  limit = 4,
): { label: 0 | 1; text: string }[] {
  const { train } = getPublicCorpus();
  const hits: { label: 0 | 1; text: string }[] = [];
  const cap = clamp(Math.round(trainCount), 1, train.length);
  for (let i = 0; i < cap; i++) {
    const msg = train[i];
    if (msg.tokens.includes(word)) {
      hits.push({ label: msg.label, text: msg.text });
      if (hits.length >= limit) break;
    }
  }
  return hits;
}
