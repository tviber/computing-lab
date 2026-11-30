import { describe, expect, it } from "vitest";
import { getPublicCorpus } from "./corpus.ts";
import { TRAIN_ROWS, VAL_ROWS } from "./corpusData.ts";
import {
  CHAIN_RULE_STEPS,
  LIKELIHOOD_STEPS,
  LOGARITHM_STEPS,
  evaluateChainRuleDraft,
  evaluateLikelihoodDraft,
  evaluateLogLossDraft,
  likelihoodBranch,
} from "./derivation.ts";
import { evaluateManualWeights } from "./manualEvaluation.ts";
import { alwaysZeroBaseline, BLIND_GUESS_LOSS, classifyEtaRegime, sigmoid } from "./math.ts";
import {
  buildWordSliceDataset,
  evaluateSliceAt,
  sampleLossSliceCurve,
  SLICE_WORD_OPTIONS,
  stepSliceWeight,
} from "./lossSlice.ts";
import type { ChainRuleDraft, LikelihoodDraft, LogLossDraft } from "./protocol.ts";
import {
  checkRedTeamHam,
  checkRedTeamSpam,
  createRedTeamClassifier,
  DEFENDER_MESSAGES,
  DEFENDER_WORDS,
  HACK_TARGETS,
  inspectVariant,
  RED_TEAM_RULES,
} from "./smsDefense.ts";
import { inspectCorpusMessageWithModel, inspectMessageWithModel } from "./tokenizer.ts";
import { singleUpdateDemo, trainLogisticRegression } from "./training.ts";
import { rethresholdPredictions, selectExperienceThreshold, sweepThresholds } from "./vectorize.ts";

const UNSAFE_OR_PII_PATTERNS: { name: string; re: RegExp }[] = [
  { name: "raw-mobile", re: /(?<!\d)1[3-9]\d{9}(?!\d)/ },
  { name: "masked-mobile", re: /(?<!\d)1\d{2}[x*]{4}\d{2,4}/i },
  { name: "hotline-400-800", re: /(?<!\d)[48]00[-\s]?\d{3}[-\s]?\d{4}/ },
  { name: "raw-url", re: /https?:\/\/|www\./i },
  { name: "profanity-or-sexual-violence", re: /强奸|强暴|乱伦|轮奸|他妈|操你|滚蛋|蠢货/ },
];

describe("logistic-regression domain engine", () => {
  it("loads stratified 1400 train + 300 val corpus with ~86% always-zero baseline", () => {
    const corpus = getPublicCorpus();
    expect(corpus.train).toHaveLength(1400);
    expect(corpus.val).toHaveLength(300);
    expect(corpus.fullTrainVocab.size).toBeGreaterThan(5000);
    expect(alwaysZeroBaseline(corpus.val)).toBeCloseTo(0.86, 3);
  });

  it("keeps public train + val SMS corpus free of unredacted PII and classroom-unsafe text", () => {
    const allRows = [...TRAIN_ROWS, ...VAL_ROWS];
    expect(allRows).toHaveLength(1700);
    for (const row of allRows) {
      const text = row.split("\t")[1] ?? "";
      for (const rule of UNSAFE_OR_PII_PATTERNS) {
        expect(text, `row violated ${rule.name}: ${text}`).not.toMatch(rule.re);
      }
    }
  });

  it("walks a rewritten advert past the keyword list while keeping the ad smell", () => {
    const original = HACK_TARGETS[0];
    const blocked = inspectVariant(original.id, original.original);
    expect(blocked.blocked).toBe(true);
    expect(blocked.hits.length).toBeGreaterThan(0);

    const rewritten = inspectVariant(original.id, "限时名额开抢了，老客户专享优惠，回我一声");
    expect(rewritten.blocked).toBe(false);
    expect(rewritten.ok).toBe(true);
    expect(rewritten.signals.length).toBeGreaterThanOrEqual(2);

    const plain = inspectVariant(original.id, "有空一起吃饭");
    expect(plain.ok).toBe(false);
    expect(plain.lacksSignal).toBe(true);

    const spaced = inspectVariant(original.id, "免 费 领 取，限时名额，优惠券已到账");
    expect(spaced.blocked).toBe(false);
    expect(spaced.signals).toContain("限时");
    expect(spaced.ok).toBe(true);
  });

  it("keeps the defender messages solvable by hand weights and unsolvable by keyword scores alone", () => {
    const keywordOnly = evaluateManualWeights(
      { 限时: 2, 名额: 2, 优惠: 2, 领取: 2, 兑换: 2, 同学: 0, 明天: 0, 一起: 0 },
      0.4,
      DEFENDER_MESSAGES,
    );
    expect(keywordOnly.correctCount).toBeLessThan(DEFENDER_MESSAGES.length);

    const balancedWeights = {
      限时: 1.8,
      名额: 1.8,
      优惠: 1.8,
      领取: 1.8,
      兑换: 1.8,
      同学: -3,
      明天: -3,
      一起: -3,
    };
    const balanced = evaluateManualWeights(balancedWeights, -0.6, DEFENDER_MESSAGES);
    expect(balanced.correctCount).toBe(DEFENDER_MESSAGES.length);
    expect(balanced.emptyProbability).toBeLessThan(0.5);

    const { fullTrainVocab } = getPublicCorpus();
    const weightMap = new Map(Object.entries(balancedWeights));
    DEFENDER_MESSAGES.forEach((sms, index) => {
      const fromText = inspectMessageWithModel(sms.text, weightMap, -0.6, fullTrainVocab, 0.5);
      const fromTokens = inspectCorpusMessageWithModel(sms, weightMap, -0.6, fullTrainVocab, 0.5);
      expect(fromText.probability).toBeCloseTo(balanced.items[index].probability, 12);
      expect(fromTokens.probability).toBeCloseTo(balanced.items[index].probability, 12);
      expect(fromText.pred).toBe(balanced.items[index].pred);
    });
    expect(DEFENDER_WORDS).toHaveLength(8);
  });

  it("ships a staged derivation key without leaking later steps into earlier stages", () => {
    for (const step of [...LIKELIHOOD_STEPS, ...LOGARITHM_STEPS, ...CHAIN_RULE_STEPS]) {
      expect(step.options.filter((option) => option.id === step.correct)).toHaveLength(1);
      expect(step.options).toHaveLength(3);
    }

    expect(LIKELIHOOD_STEPS).toHaveLength(2);
    expect(LOGARITHM_STEPS).toHaveLength(3);
    expect(CHAIN_RULE_STEPS).toHaveLength(3);
    const sigmoidStep = CHAIN_RULE_STEPS[1];
    expect(sigmoidStep.given?.label).toBe("复合函数与链式法则");
    expect(sigmoidStep.given?.tex).toContain("g'(f(z))");
    expect(sigmoidStep.given?.tex).toContain("f'(z)");
    expect(
      JSON.stringify({
        question: sigmoidStep.question,
        cheat: sigmoidStep.cheat,
        options: sigmoidStep.options,
      }),
    ).not.toContain("p(1-p)");
    expect(JSON.stringify(LIKELIHOOD_STEPS)).not.toMatch(/\\ln|partial|chain|乘以/);
    expect(LOGARITHM_STEPS[0].options.map((option) => option.id)).toContain("ln-both");
    expect(LOGARITHM_STEPS[0].options.map((option) => option.id)).toContain("differentiate");
    expect(JSON.stringify(LOGARITHM_STEPS)).not.toMatch(/frac\{\\partial L\}\{\\partial w/);

    const likelihood: LikelihoodDraft = {
      yCase: 1,
      single: LIKELIHOOD_STEPS[0].correct,
      product: LIKELIHOOD_STEPS[1].correct,
    };
    expect(evaluateLikelihoodDraft(likelihood).passed).toBe(true);
    expect(evaluateLikelihoodDraft({ ...likelihood, product: "sum" }).passed).toBe(false);

    const logLoss: LogLossDraft = {
      logBoth: LOGARITHM_STEPS[0].correct,
      expand: LOGARITHM_STEPS[1].correct,
      bce: LOGARITHM_STEPS[2].correct,
    };
    expect(evaluateLogLossDraft(logLoss).passed).toBe(true);
    expect(evaluateLogLossDraft({ ...logLoss, logBoth: "differentiate" }).passed).toBe(false);

    const chainRule: ChainRuleDraft = {
      eye: CHAIN_RULE_STEPS[0].correct,
      sigmoid: CHAIN_RULE_STEPS[1].correct,
      zj: CHAIN_RULE_STEPS[2].correct,
      cancelled: true,
    };
    const evaluation = evaluateChainRuleDraft(chainRule);
    expect(evaluation.passed).toBe(true);
    expect(evaluation.total).toBe(CHAIN_RULE_STEPS.length + 1);

    const uncancelled = evaluateChainRuleDraft({ ...chainRule, cancelled: false });
    expect(uncancelled.passed).toBe(false);
    expect(uncancelled.score).toBe(CHAIN_RULE_STEPS.length);

    const wrong = evaluateChainRuleDraft({ ...chainRule, eye: "no-minus" });
    expect(wrong.passed).toBe(false);

    expect(likelihoodBranch({ ...likelihood, yCase: 0 }).tex).toBe("P_i=1-p_i");
    expect(likelihoodBranch(likelihood).tex).toBe("P_i=p_i");
  });

  it("shows the trained model reads a bag of words, not a sentence", () => {
    const classifier = createRedTeamClassifier({ eta: 0.1, epochs: 12 });
    const disguisedAd = classifier.inspect("限时 名额 优惠 领取 兑换");
    const reordered = classifier.inspect("兑换 领取 优惠 名额 限时");
    expect(reordered.probability).toBeCloseTo(disguisedAd.probability, 10);

    // A real advert the corpus never taught the model to fear slips right through.
    expect(checkRedTeamSpam(disguisedAd).ok).toBe(true);

    // And a harmless-looking line stuffed with words the model hates gets shot down.
    const mistakenHam = classifier.inspect("关于活动详情，请回复确认，促销特价咨询");
    expect(mistakenHam.probability).toBeGreaterThan(RED_TEAM_RULES.hamMinProbability);
    expect(checkRedTeamHam(mistakenHam).ok).toBe(true);
  });

  it("matches model prediction and UI inspection bit-for-bit across all 300 validation SMS", () => {
    const corpus = getPublicCorpus();
    const run = trainLogisticRegression({ trainCount: 1400, eta: 0.1, epochs: 12, threshold: 0.5 });

    for (const threshold of [0.4, 0.5]) {
      const evaluated = rethresholdPredictions(run.valPredictions, threshold);
      expect(evaluated.predictions).toHaveLength(300);

      for (let i = 0; i < corpus.val.length; i++) {
        const msg = corpus.val[i];
        const pred = evaluated.predictions[i];
        const fromCorpus = inspectCorpusMessageWithModel(
          msg,
          run.finalModel.weightsByWord,
          run.finalModel.bias,
          run.finalModel.vocabSet,
          threshold,
          run.finalModel.wordToIndex,
        );
        const fromText = inspectMessageWithModel(
          msg.text,
          run.finalModel.weightsByWord,
          run.finalModel.bias,
          run.finalModel.vocabSet,
          threshold,
          run.finalModel.wordToIndex,
        );

        expect(fromCorpus.keptWords).toEqual(fromText.keptWords);
        expect(fromCorpus.rawZ).toBeCloseTo(fromText.rawZ, 12);
        expect(fromCorpus.probability).toBeCloseTo(pred.probability, 12);
        expect(fromText.probability).toBeCloseTo(pred.probability, 12);
        expect(fromCorpus.pred).toBe(pred.pred);
        expect(fromText.pred).toBe(pred.pred);
      }
    }
  });

  it("trains reproducible shuffled SGD epochs per seed while keeping BGD invariant", () => {
    const runA = trainLogisticRegression({
      trainCount: 1400,
      eta: 0.1,
      epochs: 8,
      seed: 2026,
      includeBgd: true,
    });
    const runASame = trainLogisticRegression({
      trainCount: 1400,
      eta: 0.1,
      epochs: 8,
      seed: 2026,
      includeBgd: true,
    });
    const runB = trainLogisticRegression({
      trainCount: 1400,
      eta: 0.1,
      epochs: 8,
      seed: 999,
      includeBgd: true,
    });
    const unshuffled = trainLogisticRegression({
      trainCount: 1400,
      eta: 0.1,
      epochs: 8,
      seed: 2026,
      shuffleEpochs: false,
      includeBgd: true,
    });

    expect(runA.epochsHistory).toEqual(runASame.epochsHistory);
    expect(runA.bgdHistory).toEqual(runB.bgdHistory);
    expect(runA.epochsHistory[1].trainLoss).not.toBeCloseTo(runB.epochsHistory[1].trainLoss, 6);
    expect(runA.epochsHistory[1].trainLoss).not.toBeCloseTo(
      unshuffled.epochsHistory[1].trainLoss,
      6,
    );
  });

  it("trains deterministic SGD with real intra-epoch jitter and differentiates eta regimes", () => {
    const slow = trainLogisticRegression({ trainCount: 1400, eta: 0.002, epochs: 12 });
    const steady = trainLogisticRegression({
      trainCount: 1400,
      eta: 0.1,
      epochs: 12,
      includeTrace: true,
      includeBgd: true,
    });
    const volatile = trainLogisticRegression({ trainCount: 1400, eta: 5.0, epochs: 12 });

    expect(steady.epochsHistory[0].trainLoss).toBeCloseTo(BLIND_GUESS_LOSS, 3);
    expect(steady.epochsHistory[12].trainLoss).toBeLessThan(0.05);
    expect(steady.epochsHistory[12].valLoss).toBeLessThan(0.11);
    expect(slow.epochsHistory[12].valLoss).toBeGreaterThan(0.14);
    expect(volatile.epochsHistory[12].valLoss).toBeGreaterThan(0.18);

    expect(steady.intraEpochTrace.length).toBeGreaterThan(20);
    expect(steady.bgdHistory).toHaveLength(13);
    expect(classifyEtaRegime(0.002).id).toBe("slow");
    expect(classifyEtaRegime(0.1).id).toBe("steady");
    expect(classifyEtaRegime(3.5).id).toBe("volatile");
  });

  it("trades precision against recall across thresholds and surfaces overfitting on small samples", () => {
    const small = trainLogisticRegression({
      trainCount: 150,
      eta: 0.1,
      epochs: 15,
      threshold: 0.45,
    });
    const full = trainLogisticRegression({
      trainCount: 1400,
      eta: 0.1,
      epochs: 15,
      threshold: 0.45,
    });

    const smallLast = small.epochsHistory[small.epochsHistory.length - 1];
    expect(smallLast.trainAcc).toBeGreaterThan(0.98);
    expect(small.finalMetrics.oovRate).toBeGreaterThan(0.35);
    expect(small.finalMetrics.recall).toBeLessThan(0.25);

    expect(full.finalMetrics.oovRate).toBeLessThan(small.finalMetrics.oovRate);
    expect(full.finalMetrics.recall).toBeGreaterThan(0.75);
    expect(full.finalMetrics.precision).toBeGreaterThan(0.9);

    const curve = sweepThresholds(full.valPredictions);
    const automaticThreshold = selectExperienceThreshold(full.valPredictions);
    const allCandidates = Array.from({ length: 91 }, (_, index) => (index + 5) / 100);
    expect(rethresholdPredictions(full.valPredictions, automaticThreshold).metrics.f1).toBe(
      Math.max(
        ...allCandidates.map(
          (threshold) => rethresholdPredictions(full.valPredictions, threshold).metrics.f1,
        ),
      ),
    );
    expect(selectExperienceThreshold([])).toBe(0.5);
    const lowThresh = curve.find((c) => Math.abs(c.threshold - 0.15) < 0.001)!;
    const highThresh = curve.find((c) => Math.abs(c.threshold - 0.85) < 0.001)!;
    expect(lowThresh.recall).toBeGreaterThan(highThresh.recall);
    expect(highThresh.precision).toBeGreaterThanOrEqual(lowThresh.precision);

    const re = rethresholdPredictions(full.valPredictions, 0.4);
    expect(re.metrics.precision).toBeGreaterThanOrEqual(0.9);
    expect(re.metrics.recall).toBeGreaterThanOrEqual(0.8);
  });

  it("computes single-step gradient updates and message inspection coherently", () => {
    const demo = singleUpdateDemo(0.2, 1, 0.1);
    expect(demo.errorSignal).toBeCloseTo(-0.8, 5);
    expect(demo.deltaW).toBeCloseTo(0.08, 5);
    expect(demo.direction).toBe("up");

    const corpus = getPublicCorpus();
    const inspection = inspectMessageWithModel(
      "免费领取红包",
      new Map([
        ["免费", 1.5],
        ["领取", 1.2],
      ]),
      -1.0,
      corpus.fullTrainVocab,
      0.5,
    );
    expect(inspection.rawZ).toBeCloseTo(1.7, 5);
    expect(inspection.probability).toBeCloseTo(sigmoid(1.7), 6);
    expect(inspection.pred).toBe(1);
  });

  it("computes 1D weight-loss slices with convex bowls and asymmetric gradient steps", () => {
    const corpus = getPublicCorpus();
    const run = trainLogisticRegression({ trainCount: 1400, eta: 0.1, epochs: 12 });

    for (const opt of SLICE_WORD_OPTIONS) {
      const zeroDs = buildWordSliceDataset(opt.word, corpus.train, null);
      expect(zeroDs.posCount).toBeGreaterThan(0);
      expect(zeroDs.negCount).toBeGreaterThan(0);

      const zeroCurve = sampleLossSliceCurve(zeroDs.samples);
      const expectedOptW = Math.log(zeroDs.posCount / zeroDs.negCount);
      expect(zeroCurve.minPoint.w).toBeCloseTo(expectedOptW, 0);

      const trainedDs = buildWordSliceDataset(opt.word, corpus.train, run.finalModel);
      expect(trainedDs.totalCount).toBe(zeroDs.totalCount);
      const trainedCurve = sampleLossSliceCurve(trainedDs.samples);
      expect(trainedCurve.maxLoss).toBeGreaterThan(trainedCurve.minLoss);
    }

    const freeDs = buildWordSliceDataset("免费", corpus.train, null);
    const stepRight = stepSliceWeight(freeDs.samples, 1.5, 2.0, "right");
    expect(stepRight.to.w).toBeGreaterThan(1.5);
    const stepBackLeft = stepSliceWeight(freeDs.samples, stepRight.to.w, 2.0, "left");
    expect(stepBackLeft.to.w).not.toBeCloseTo(1.5, 2);
    expect(stepRight.from.grad).not.toBeCloseTo(stepRight.to.grad, 2);

    const optW = Math.log(freeDs.posCount / freeDs.negCount);
    const atMin = stepSliceWeight(freeDs.samples, optW, 2.0, "descent");
    expect(atMin.isAtMinimum).toBe(true);
    expect(Math.abs(atMin.actualDelta)).toBeLessThan(1e-3);

    const haoDs = buildWordSliceDataset("好", corpus.train, null);
    const jump1 = stepSliceWeight(haoDs.samples, 2.0, 6.5, "descent");
    expect(jump1.to.w).toBeLessThan(0);
    const jump2 = stepSliceWeight(haoDs.samples, jump1.to.w, 6.5, "descent");
    expect(jump2.to.w).toBeGreaterThan(0);
    expect(jump2.to.w).not.toBeCloseTo(2.0, 2);
    expect(evaluateSliceAt(haoDs.samples, jump2.to.w).loss).toBeLessThan(jump1.from.loss);

    const freeEval = evaluateSliceAt(freeDs.samples, 2.0);
    expect(freeEval.totalCount).toBe(14);
    expect(freeEval.correctCount).toBe(8);
    expect(freeEval.fpCount).toBe(6);
    expect(freeEval.fnCount).toBe(0);
    expect(freeEval.meanProb).toBeCloseTo(sigmoid(2.0), 6);
  });

  it("estimates trainSpamRate strictly from the training split without peeking at validation labels", () => {
    const trainMessages = [
      { id: 1, label: 1 as const, text: "a", tokens: ["a"] },
      { id: 2, label: 1 as const, text: "a", tokens: ["a"] },
      { id: 3, label: 0 as const, text: "b", tokens: ["b"] },
      { id: 4, label: 0 as const, text: "b", tokens: ["b"] },
    ];
    const valMessages = [
      { id: 10, label: 1 as const, text: "a", tokens: ["a"] },
      { id: 11, label: 0 as const, text: "b", tokens: ["b"] },
      { id: 12, label: 0 as const, text: "b", tokens: ["b"] },
      { id: 13, label: 0 as const, text: "b", tokens: ["b"] },
      { id: 14, label: 0 as const, text: "b", tokens: ["b"] },
    ];
    const customRun = trainLogisticRegression({
      eta: 0.1,
      epochs: 2,
      trainMessages,
      valMessages,
      trainCount: 4,
    });
    expect(customRun.trainSpamRate).toBeCloseTo(0.5, 6);
    expect(customRun.baselineAcc).toBeCloseTo(0.8, 6);
  });
});
