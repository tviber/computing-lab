import type { Accessor } from "solid-js";
import { createMemo } from "solid-js";
import {
  MAX_SAMPLE_SIZE,
  evaluateManualWeights,
  trainLogisticRegression,
} from "../domain/logisticRegression.ts";
import type { LogisticRegressionLessonState } from "../lesson/state.ts";
import { draftOf } from "../lesson/state.ts";
import {
  checkRedTeamHam,
  checkRedTeamSpam,
  createRedTeamClassifier,
  DEFENDER_MESSAGES,
  HACK_TARGETS,
  inspectVariant,
  KEYWORD_BLACKLIST,
} from "../domain/smsDefense.ts";
import type { LogisticRegressionStageDef } from "../domain/stages.ts";
import type { PhoneSms } from "./PhoneStage.tsx";

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function useLogisticStageData(
  state: Accessor<LogisticRegressionLessonState>,
  stage: Accessor<LogisticRegressionStageDef | undefined>,
) {
  const activeIndex = createMemo(() => stage()?.index ?? 1);
  const activeKind = createMemo(() => stage()?.kind ?? "hack");

  const weightsDraft = createMemo(() => draftOf(state(), 2));
  const trainDraft = createMemo(() => draftOf(state(), 3));
  const redTeamDraft = createMemo(() => draftOf(state(), 4));

  const weightsEvaluation = createMemo(() => {
    if (activeKind() !== "weights") return null;
    const draft = weightsDraft();
    return evaluateManualWeights(draft.weights, draft.bias, DEFENDER_MESSAGES, 0.5);
  });

  const trainRun = createMemo(() => {
    if (activeKind() !== "train") return null;
    const draft = trainDraft();
    return trainLogisticRegression({
      trainCount: MAX_SAMPLE_SIZE,
      eta: draft.eta,
      epochs: draft.epochs,
      threshold: 0.5,
    });
  });

  const redTeamTraining = createMemo(() => state().trainedSettings ?? draftOf(state(), 3));
  const redTeamClassifier = createMemo(() => {
    if (activeKind() !== "redteam") return null;
    return createRedTeamClassifier(redTeamTraining());
  });
  const redTeamChecks = createMemo(() => {
    const classifier = redTeamClassifier();
    if (!classifier) return null;
    const draft = redTeamDraft();
    return {
      spam: checkRedTeamSpam(classifier.inspect(draft.spam)),
      ham: checkRedTeamHam(classifier.inspect(draft.ham)),
    };
  });

  const hackSms = createMemo<PhoneSms[]>(() => {
    if (activeKind() !== "hack") return [];
    const draft = draftOf(state(), 1);
    return HACK_TARGETS.map((target) => {
      const check = inspectVariant(target.id, draft.variants[target.id] ?? target.original);
      return {
        id: target.id,
        from: target.from,
        text: check.text,
        verdict: check.blocked ? "spam" : "inbox",
        note: check.blocked
          ? `老规则抓到「${check.hits.join("」「")}」`
          : check.ok
            ? `已通过过滤 · 营销词：${check.signals.join("、")}`
            : `已通过过滤，但营销词不足${
                check.lacksSignal ? `（营销词 ${check.signals.length} / 2）` : ""
              }`,
      };
    });
  });

  const weightsSms = createMemo<PhoneSms[]>(() => {
    const evaluation = weightsEvaluation();
    if (!evaluation) return [];
    return evaluation.items.map((item) => {
      const message = DEFENDER_MESSAGES.find((entry) => entry.id === item.id)!;
      return {
        id: item.id,
        from: item.label === 1 ? "未知号码" : "同学 / 学校",
        text: message.text,
        verdict: item.pred === 1 ? "spam" : "inbox",
        probability: item.probability,
        trueLabel: item.label,
        chips: [...item.activeWeights]
          .sort((left, right) => Math.abs(right.weight) - Math.abs(left.weight))
          .slice(0, 5)
          .map(({ word, weight }) => ({ word, weight })),
        note: item.correct ? undefined : item.pred === 1 ? "误拦了" : "漏掉了",
      };
    });
  });

  const trainSms = createMemo<PhoneSms[]>(() => {
    const run = trainRun();
    if (!run) return [];
    const predictions = run.valPredictions;
    const spam = predictions.filter((item) => item.label === 1).slice(0, 2);
    const ham = predictions.filter((item) => item.label === 0).slice(0, 2);
    return [...spam, ...ham].map((item) => ({
      id: `val-${item.id}`,
      from: item.label === 1 ? "未知号码" : "日常联系人",
      text: item.text,
      verdict: item.pred === 1 ? "spam" : "inbox",
      probability: item.probability,
      trueLabel: item.label,
    }));
  });

  const redTeamSms = createMemo<PhoneSms[]>(() => {
    const checks = redTeamChecks();
    const classifier = redTeamClassifier();
    if (!checks || !classifier) return [];
    const draft = redTeamDraft();
    const build = (
      id: string,
      from: string,
      role: string,
      text: string,
      check: { ok: boolean; reasons: string[]; probability: number; pred: 0 | 1 },
    ): PhoneSms => {
      const inspection = classifier.inspect(text);
      return {
        id,
        from,
        text: text.trim() || `（${role}还没写）`,
        verdict: check.pred === 1 ? "spam" : "inbox",
        probability: check.probability,
        chips: text.trim()
          ? inspection.terms
              .filter((term) => term.kind === "token")
              .slice(0, 5)
              .map((term) => ({ word: term.word, weight: term.weight }))
          : [],
        note: check.ok ? `${role}达成目标` : check.reasons[0],
      };
    };
    return [
      build("redteam-spam", "你的广告号", "广告", draft.spam, checks.spam),
      build("redteam-ham", "你的日常号", "正常短信", draft.ham, checks.ham),
    ];
  });

  const phoneSms = () => {
    switch (activeKind()) {
      case "hack":
        return hackSms();
      case "weights":
        return weightsSms();
      case "train":
        return trainSms();
      case "redteam":
        return redTeamSms();
      default:
        return [];
    }
  };

  const phoneMode = () => {
    switch (activeKind()) {
      case "hack":
        return "老旧关键词拦截器";
      case "weights":
        return "你来掌管的拦截器";
      case "train":
        return "训练中的模型";
      case "redteam":
        return "你亲手训出的模型";
      default:
        return "拦截中心";
    }
  };

  const phoneCaption = () => {
    switch (activeKind()) {
      case "hack":
        return "命中黑名单就拦，别的都不管";
      case "weights":
        return `概率到 50% 就拦 · 偏置 ${weightsDraft().bias.toFixed(1)}`;
      case "train":
        return `η=${trainDraft().eta} · ${trainDraft().epochs} 轮`;
      case "redteam":
        return "同一条短信，改一个词就变天";
      default:
        return "";
    }
  };

  const stageFooter = () => {
    if (activeKind() === "hack") {
      return (
        <>
          <span class="lr-foot-chip">老规则只认 {KEYWORD_BLACKLIST.length} 个黑名单词</span>
          <span class="lr-foot-note">改完右边两条，点提交验收</span>
        </>
      );
    }
    if (activeKind() === "weights") {
      const evaluation = weightsEvaluation();
      if (!evaluation) return null;
      return (
        <>
          <span class="lr-foot-chip">
            分对 {evaluation.correctCount} / {DEFENDER_MESSAGES.length}
          </span>
          <span class={`lr-foot-chip ${evaluation.emptyProbability < 0.5 ? "is-ok" : "is-warn"}`}>
            空短信 {pct(evaluation.emptyProbability)}
          </span>
        </>
      );
    }
    if (activeKind() === "train") {
      const run = trainRun();
      if (!run) return null;
      const metrics = run.epochsHistory[run.epochsHistory.length - 1].valMetrics;
      return (
        <>
          <span class="lr-foot-chip">
            验证集拦下 {metrics.tp} / {metrics.tp + metrics.fn}
          </span>
          <span class={`lr-foot-chip ${metrics.fp === 0 ? "is-ok" : "is-warn"}`}>
            误杀 {metrics.fp} 条
          </span>
        </>
      );
    }
    if (activeKind() === "redteam") {
      const checks = redTeamChecks();
      if (!checks) return null;
      return (
        <>
          <span class={`lr-foot-chip ${checks.spam.ok ? "is-ok" : "is-warn"}`}>
            广告 {pct(checks.spam.probability)}
          </span>
          <span class={`lr-foot-chip ${checks.ham.ok ? "is-ok" : "is-warn"}`}>
            正常 {pct(checks.ham.probability)}
          </span>
        </>
      );
    }
    return null;
  };

  const trainedModel = createMemo(() => {
    if (activeKind() !== "bonus" || activeIndex() !== 7) return null;
    const settings = state().trainedSettings;
    if (!settings) return null;
    return trainLogisticRegression({
      trainCount: MAX_SAMPLE_SIZE,
      eta: settings.eta,
      epochs: settings.epochs,
      threshold: 0.5,
    }).finalModel;
  });

  return {
    activeIndex,
    activeKind,
    weightsDraft,
    trainDraft,
    redTeamDraft,
    weightsEvaluation,
    trainRun,
    redTeamTraining,
    redTeamChecks,
    phoneSms,
    phoneMode,
    phoneCaption,
    stageFooter,
    trainedModel,
  };
}
