import type { SaveStatus } from "../../../shared/lab/contracts.ts";
import {
  markSaveStatus,
  markSyncConflict,
  statusForStage,
  type SaveStatusByStage,
  type SyncConflictByStage,
} from "../../../shared/lab/saveStatus.ts";
import {
  clamp,
  clampEpochs,
  clampEta,
  MAX_MANUAL_BIAS,
  MAX_MANUAL_WEIGHT,
  MIN_MANUAL_BIAS,
  MIN_MANUAL_WEIGHT,
} from "../domain/logisticRegression.ts";
import { CHAIN_RULE_STEPS, LIKELIHOOD_STEPS, LOGARITHM_STEPS } from "../domain/derivation.ts";
import type {
  ChainRuleDraft,
  DerivationDraft,
  HackDraft,
  LikelihoodDraft,
  LogisticRegressionDraft,
  LogisticRegressionJudgeResult,
  LogisticRegressionProjectExtras,
  LogisticRegressionTestSummary,
  LogLossDraft,
  RedTeamDraft,
  TrainDraft,
  TrainingSettings,
  WeightsDraft,
} from "../domain/protocol.ts";
import { DEFENDER_MESSAGES, DEFENDER_WORDS, HACK_TARGETS } from "../domain/smsDefense.ts";
import {
  getLogisticRegressionStage,
  logisticRegressionStageUnlocked,
  nextLogisticRegressionStage,
  type LogisticRegressionStageDef,
} from "../domain/stages.ts";

export type { SaveStatus };

const MAX_MESSAGE_CHARS = 120;
const STAGE_INDEXES = [1, 2, 3, 4, 5, 6, 7] as const;
const MAX_STAGE_INDEX = STAGE_INDEXES[STAGE_INDEXES.length - 1];

type DraftByStage = {
  1: HackDraft;
  2: WeightsDraft;
  3: TrainDraft;
  4: RedTeamDraft;
  5: LikelihoodDraft;
  6: LogLossDraft;
  7: ChainRuleDraft;
};

export type LogisticRegressionStageIndex = keyof DraftByStage;
export type LogisticRegressionDerivationStageIndex = 5 | 6 | 7;

function defaultHackDraft(): HackDraft {
  return {
    variants: Object.fromEntries(HACK_TARGETS.map((target) => [target.id, target.original])),
  };
}

function defaultWeightsDraft(): WeightsDraft {
  return {
    weights: {
      限时: 2,
      名额: 2,
      优惠: 2,
      领取: 2,
      兑换: 2,
      同学: 0,
      明天: 0,
      一起: 0,
    },
    bias: 0.4,
    selectedMsgId: DEFENDER_MESSAGES[0].id,
  };
}

function defaultTrainDraft(): TrainDraft {
  return {
    eta: 0.01,
    epochs: 10,
    inspectEpoch: 10,
    showBgd: false,
  };
}

function defaultRedTeamDraft(): RedTeamDraft {
  return { spam: "", ham: "" };
}

function defaultLikelihoodDraft(): LikelihoodDraft {
  return {
    yCase: 1,
    single: null,
    product: null,
  };
}

function defaultLogLossDraft(): LogLossDraft {
  return {
    logBoth: null,
    expand: null,
    bce: null,
  };
}

function defaultChainRuleDraft(): ChainRuleDraft {
  return {
    eye: null,
    sigmoid: null,
    zj: null,
    cancelled: false,
  };
}

function clampMessage(raw: unknown, fallback: string): string {
  return typeof raw === "string" ? raw.slice(0, MAX_MESSAGE_CHARS) : fallback;
}

export function sanitizeHackDraft(raw: unknown): HackDraft {
  const base = defaultHackDraft();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;
  const variants: Record<string, string> = { ...base.variants };
  if (obj.variants && typeof obj.variants === "object") {
    const rawVariants = obj.variants as Record<string, unknown>;
    for (const target of HACK_TARGETS) {
      variants[target.id] = clampMessage(rawVariants[target.id], target.original);
    }
  }
  return { variants };
}

export function sanitizeWeightsDraft(raw: unknown): WeightsDraft {
  const base = defaultWeightsDraft();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;
  const weights: Record<string, number> = { ...base.weights };
  if (obj.weights && typeof obj.weights === "object") {
    const rawWeights = obj.weights as Record<string, unknown>;
    for (const word of DEFENDER_WORDS) {
      const value = rawWeights[word];
      if (typeof value === "number" && Number.isFinite(value)) {
        weights[word] = Number(clamp(value, MIN_MANUAL_WEIGHT, MAX_MANUAL_WEIGHT).toFixed(2));
      }
    }
  }
  const bias =
    typeof obj.bias === "number" && Number.isFinite(obj.bias)
      ? Number(clamp(obj.bias, MIN_MANUAL_BIAS, MAX_MANUAL_BIAS).toFixed(2))
      : base.bias;
  const messageIds = new Set(DEFENDER_MESSAGES.map((message) => message.id));
  const selectedMsgId =
    typeof obj.selectedMsgId === "string" && messageIds.has(obj.selectedMsgId)
      ? obj.selectedMsgId
      : base.selectedMsgId;
  return { weights, bias, selectedMsgId };
}

export function sanitizeTrainDraft(raw: unknown): TrainDraft {
  const base = defaultTrainDraft();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;
  const eta = typeof obj.eta === "number" ? clampEta(obj.eta) : base.eta;
  const epochs = typeof obj.epochs === "number" ? clampEpochs(obj.epochs) : base.epochs;
  const inspectEpochRaw =
    typeof obj.inspectEpoch === "number" && Number.isFinite(obj.inspectEpoch)
      ? Math.round(obj.inspectEpoch)
      : epochs;
  const inspectEpoch = Math.max(0, Math.min(epochs, inspectEpochRaw));
  const showBgd = typeof obj.showBgd === "boolean" ? obj.showBgd : base.showBgd;
  return { eta, epochs, inspectEpoch, showBgd };
}

export function sanitizeRedTeamDraft(raw: unknown): RedTeamDraft {
  const base = defaultRedTeamDraft();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;
  return {
    spam: clampMessage(obj.spam, base.spam),
    ham: clampMessage(obj.ham, base.ham),
  };
}

function optionIdsFor(steps: typeof LIKELIHOOD_STEPS): Record<string, Set<string>> {
  return Object.fromEntries(
    steps.map((step) => [step.id, new Set(step.options.map((option) => option.id))]),
  );
}

const LIKELIHOOD_OPTION_IDS = optionIdsFor(LIKELIHOOD_STEPS);
const LOGARITHM_OPTION_IDS = optionIdsFor(LOGARITHM_STEPS);
const CHAIN_RULE_OPTION_IDS = optionIdsFor(CHAIN_RULE_STEPS);

function pickOption(
  obj: Record<string, unknown>,
  stepId: string,
  allowedByStep: Record<string, Set<string>>,
): string | null {
  const value = obj[stepId];
  const allowed = allowedByStep[stepId];
  return typeof value === "string" && allowed?.has(value) ? value : null;
}

export function sanitizeLikelihoodDraft(raw: unknown): LikelihoodDraft {
  const base = defaultLikelihoodDraft();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;
  return {
    yCase: obj.yCase === 0 ? 0 : 1,
    single: pickOption(obj, "single", LIKELIHOOD_OPTION_IDS),
    product: pickOption(obj, "product", LIKELIHOOD_OPTION_IDS),
  };
}

export function sanitizeLogLossDraft(raw: unknown): LogLossDraft {
  const base = defaultLogLossDraft();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;
  return {
    logBoth: pickOption(obj, "logBoth", LOGARITHM_OPTION_IDS),
    expand: pickOption(obj, "expand", LOGARITHM_OPTION_IDS),
    bce: pickOption(obj, "bce", LOGARITHM_OPTION_IDS),
  };
}

export function sanitizeChainRuleDraft(raw: unknown): ChainRuleDraft {
  const base = defaultChainRuleDraft();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;
  return {
    eye: pickOption(obj, "eye", CHAIN_RULE_OPTION_IDS),
    sigmoid: pickOption(obj, "sigmoid", CHAIN_RULE_OPTION_IDS),
    zj: pickOption(obj, "zj", CHAIN_RULE_OPTION_IDS),
    cancelled: obj.cancelled === true,
  };
}

function defaultDraftForStage(stageIndex: number): LogisticRegressionDraft {
  switch (stageIndex) {
    case 1:
      return defaultHackDraft();
    case 2:
      return defaultWeightsDraft();
    case 3:
      return defaultTrainDraft();
    case 4:
      return defaultRedTeamDraft();
    case 5:
      return defaultLikelihoodDraft();
    case 6:
      return defaultLogLossDraft();
    case 7:
      return defaultChainRuleDraft();
    default:
      return defaultHackDraft();
  }
}

export function sanitizeLogisticRegressionDraft(
  stageIndex: number,
  raw: unknown,
): LogisticRegressionDraft {
  switch (stageIndex) {
    case 1:
      return sanitizeHackDraft(raw);
    case 2:
      return sanitizeWeightsDraft(raw);
    case 3:
      return sanitizeTrainDraft(raw);
    case 4:
      return sanitizeRedTeamDraft(raw);
    case 5:
      return sanitizeLikelihoodDraft(raw);
    case 6:
      return sanitizeLogLossDraft(raw);
    case 7:
      return sanitizeChainRuleDraft(raw);
    default:
      return sanitizeHackDraft(raw);
  }
}

export type LogisticRegressionLessonState = {
  stageIndex: number;
  pinnedStage: number | null;
  currentStage: number;
  passedStages: number[];
  drafts: Record<number, LogisticRegressionDraft>;
  conflictedLocalDrafts: Record<number, LogisticRegressionDraft>;
  draftRevisions: Record<number, number>;
  judgeOutcome: LogisticRegressionJudgeResult | null;
  runSummaries: LogisticRegressionProjectExtras["runSummaries"];
  trainedSettings?: TrainingSettings;
  saveStatusByStage: SaveStatusByStage;
  unresolvedSyncConflicts: SyncConflictByStage;
  message: string | null;
};

export type LogisticRegressionLessonAction =
  | {
      type: "load-project";
      currentStage: number;
      passedStages: number[];
      drafts: Record<number, LogisticRegressionDraft>;
      draftRevisions?: Record<number, number>;
      runSummaries?: LogisticRegressionProjectExtras["runSummaries"];
      trainedSettings?: TrainingSettings;
      isReset?: boolean;
    }
  | { type: "select-stage"; stageIndex: number }
  | { type: "update-draft"; stageIndex: number; draft: LogisticRegressionDraft }
  | { type: "judge-result"; stageIndex: number; outcome: LogisticRegressionJudgeResult }
  | { type: "mark-saving"; stageIndex: number }
  | { type: "mark-saved"; stageIndex: number; revision?: number }
  | { type: "mark-save-error"; stageIndex: number }
  | { type: "mark-save-sync-error"; stageIndex: number }
  | {
      type: "resolve-save-conflict";
      stageIndex: number;
      draft?: LogisticRegressionDraft;
      revision?: number;
    }
  | { type: "restore-conflict-draft"; stageIndex: number }
  | { type: "discard-conflict-draft"; stageIndex: number }
  | { type: "dismiss-message" }
  | { type: "message"; text: string };

const EMPTY_SUMMARIES: LogisticRegressionProjectExtras["runSummaries"] = {
  s1: null,
  s2: null,
  s3: null,
  s4: null,
  s5: null,
  s6: null,
  s7: null,
};

const SUMMARY_KEYS: Record<number, keyof LogisticRegressionProjectExtras["runSummaries"]> = {
  1: "s1",
  2: "s2",
  3: "s3",
  4: "s4",
  5: "s5",
  6: "s6",
  7: "s7",
};

function defaultDrafts(): Record<number, LogisticRegressionDraft> {
  return {
    1: defaultHackDraft(),
    2: defaultWeightsDraft(),
    3: defaultTrainDraft(),
    4: defaultRedTeamDraft(),
    5: defaultLikelihoodDraft(),
    6: defaultLogLossDraft(),
    7: defaultChainRuleDraft(),
  };
}

export function createLogisticRegressionLessonState(
  initialStage: number | null = null,
): LogisticRegressionLessonState {
  const pinnedStage =
    initialStage !== null && getLogisticRegressionStage(initialStage) ? initialStage : null;
  return {
    stageIndex: 1,
    pinnedStage,
    currentStage: 1,
    passedStages: [],
    drafts: defaultDrafts(),
    conflictedLocalDrafts: {},
    draftRevisions: {},
    judgeOutcome: null,
    runSummaries: { ...EMPTY_SUMMARIES },
    trainedSettings: undefined,
    saveStatusByStage: {},
    unresolvedSyncConflicts: {},
    message: null,
  };
}

export function stageOf(
  state: LogisticRegressionLessonState,
): LogisticRegressionStageDef | undefined {
  return getLogisticRegressionStage(state.stageIndex);
}

export function isStageUnlocked(state: LogisticRegressionLessonState, stageIndex: number): boolean {
  return logisticRegressionStageUnlocked(state.passedStages, stageIndex);
}

export function draftOf<Index extends LogisticRegressionStageIndex>(
  state: LogisticRegressionLessonState,
  stageIndex: Index,
): DraftByStage[Index];
export function draftOf(
  state: LogisticRegressionLessonState,
  stageIndex: number,
): LogisticRegressionDraft;
export function draftOf(
  state: LogisticRegressionLessonState,
  stageIndex: number,
): LogisticRegressionDraft {
  return state.drafts[stageIndex] ?? defaultDraftForStage(stageIndex);
}

export function derivationDraftOf(
  state: LogisticRegressionLessonState,
  stageIndex: LogisticRegressionDerivationStageIndex,
): DerivationDraft {
  switch (stageIndex) {
    case 5:
      return draftOf(state, 5);
    case 6:
      return draftOf(state, 6);
    case 7:
      return draftOf(state, 7);
    default:
      throw new Error(`Stage ${stageIndex} is not a derivation stage`);
  }
}

function withDraft(
  state: LogisticRegressionLessonState,
  stageIndex: number,
  nextDraft: LogisticRegressionDraft,
): LogisticRegressionLessonState {
  return {
    ...state,
    drafts: {
      ...state.drafts,
      [stageIndex]: sanitizeLogisticRegressionDraft(stageIndex, nextDraft),
    },
    saveStatusByStage: markSaveStatus(state.saveStatusByStage, stageIndex, "dirty"),
    judgeOutcome: null,
  };
}

export function summaryForStage(
  state: LogisticRegressionLessonState,
  stageIndex: number,
  judgedStage: number | null,
): LogisticRegressionTestSummary | null {
  if (judgedStage === stageIndex && state.judgeOutcome) {
    return state.judgeOutcome.testSummary;
  }
  const key = SUMMARY_KEYS[stageIndex];
  return key ? state.runSummaries[key] : null;
}

export function transitionLogisticRegressionLesson(
  state: LogisticRegressionLessonState,
  action: LogisticRegressionLessonAction,
): LogisticRegressionLessonState {
  switch (action.type) {
    case "load-project": {
      const draftRevisions: Record<number, number> = {};
      for (const [key, revision] of Object.entries(action.draftRevisions ?? {})) {
        const index = Number(key);
        if ((STAGE_INDEXES as readonly number[]).includes(index)) {
          draftRevisions[index] = revision;
        }
      }
      const drafts = defaultDrafts();
      for (const [key, draft] of Object.entries(action.drafts)) {
        const index = Number(key);
        if ((STAGE_INDEXES as readonly number[]).includes(index)) {
          drafts[index] = sanitizeLogisticRegressionDraft(index, draft);
        }
      }
      const pinnedStage = action.isReset ? null : state.pinnedStage;
      const serverStage = Math.max(1, Math.min(action.currentStage, MAX_STAGE_INDEX));
      const candidate = pinnedStage ?? serverStage;
      const stageIndex = logisticRegressionStageUnlocked(action.passedStages, candidate)
        ? candidate
        : nextLogisticRegressionStage(action.passedStages);
      return {
        ...state,
        pinnedStage,
        stageIndex,
        currentStage: serverStage,
        passedStages: action.passedStages,
        drafts,
        conflictedLocalDrafts: {},
        draftRevisions,
        saveStatusByStage: {},
        unresolvedSyncConflicts: {},
        judgeOutcome: null,
        message: action.isReset ? null : state.message,
        runSummaries: action.runSummaries ?? { ...EMPTY_SUMMARIES },
        trainedSettings: action.trainedSettings,
      };
    }

    case "select-stage":
      if (!isStageUnlocked(state, action.stageIndex)) return state;
      return {
        ...state,
        stageIndex: action.stageIndex,
        pinnedStage: action.stageIndex,
        judgeOutcome: null,
      };

    case "update-draft":
      return action.stageIndex === state.stageIndex
        ? withDraft(state, action.stageIndex, action.draft)
        : state;

    case "judge-result": {
      const summaryKey = SUMMARY_KEYS[action.stageIndex];
      return {
        ...state,
        judgeOutcome: action.outcome,
        trainedSettings: action.outcome.trainedSettings ?? state.trainedSettings,
        passedStages: action.outcome.passedStages,
        currentStage: action.outcome.currentStage,
        runSummaries: summaryKey
          ? { ...state.runSummaries, [summaryKey]: action.outcome.testSummary }
          : state.runSummaries,
      };
    }

    case "mark-saving":
      return {
        ...state,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, action.stageIndex, "saving"),
      };
    case "mark-saved": {
      if (statusForStage(state.saveStatusByStage, action.stageIndex) !== "saving") return state;
      return {
        ...state,
        draftRevisions:
          typeof action.revision === "number"
            ? { ...state.draftRevisions, [action.stageIndex]: action.revision }
            : state.draftRevisions,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, action.stageIndex, "saved"),
      };
    }
    case "mark-save-error":
      if (statusForStage(state.saveStatusByStage, action.stageIndex) !== "saving") return state;
      return {
        ...state,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, action.stageIndex, "error"),
      };
    case "mark-save-sync-error": {
      const status = statusForStage(state.saveStatusByStage, action.stageIndex);
      if (status !== "saving" && status !== "dirty" && status !== "sync-error") return state;
      return {
        ...state,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, action.stageIndex, "sync-error"),
        unresolvedSyncConflicts: markSyncConflict(
          state.unresolvedSyncConflicts,
          action.stageIndex,
          true,
        ),
      };
    }
    case "resolve-save-conflict": {
      const status = statusForStage(state.saveStatusByStage, action.stageIndex);
      if (status !== "saving" && status !== "dirty" && status !== "sync-error") return state;
      const conflictedLocalDrafts = { ...state.conflictedLocalDrafts };
      const localDraft = state.drafts[action.stageIndex];
      if (localDraft !== undefined) conflictedLocalDrafts[action.stageIndex] = localDraft;
      return {
        ...state,
        drafts: {
          ...state.drafts,
          [action.stageIndex]: sanitizeLogisticRegressionDraft(
            action.stageIndex,
            action.draft ?? {},
          ),
        },
        conflictedLocalDrafts,
        unresolvedSyncConflicts: markSyncConflict(
          state.unresolvedSyncConflicts,
          action.stageIndex,
          false,
        ),
        draftRevisions:
          typeof action.revision === "number"
            ? { ...state.draftRevisions, [action.stageIndex]: action.revision }
            : state.draftRevisions,
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, action.stageIndex, "conflict"),
        judgeOutcome: action.stageIndex === state.stageIndex ? null : state.judgeOutcome,
      };
    }
    case "restore-conflict-draft": {
      const backup = state.conflictedLocalDrafts[action.stageIndex];
      if (backup === undefined) return state;
      const conflictedLocalDrafts = { ...state.conflictedLocalDrafts };
      delete conflictedLocalDrafts[action.stageIndex];
      const isCurrent = action.stageIndex === state.stageIndex;
      return {
        ...state,
        drafts: { ...state.drafts, [action.stageIndex]: backup },
        conflictedLocalDrafts,
        unresolvedSyncConflicts: markSyncConflict(
          state.unresolvedSyncConflicts,
          action.stageIndex,
          false,
        ),
        saveStatusByStage: markSaveStatus(state.saveStatusByStage, action.stageIndex, "dirty"),
        judgeOutcome: isCurrent ? null : state.judgeOutcome,
      };
    }
    case "discard-conflict-draft": {
      if (state.conflictedLocalDrafts[action.stageIndex] === undefined) return state;
      const conflictedLocalDrafts = { ...state.conflictedLocalDrafts };
      delete conflictedLocalDrafts[action.stageIndex];
      const status = statusForStage(state.saveStatusByStage, action.stageIndex);
      return {
        ...state,
        conflictedLocalDrafts,
        unresolvedSyncConflicts: markSyncConflict(
          state.unresolvedSyncConflicts,
          action.stageIndex,
          false,
        ),
        saveStatusByStage:
          status === "conflict"
            ? markSaveStatus(state.saveStatusByStage, action.stageIndex, "saved")
            : state.saveStatusByStage,
      };
    }
    case "dismiss-message":
      return { ...state, message: null };
    case "message":
      return { ...state, message: action.text };
  }
}
