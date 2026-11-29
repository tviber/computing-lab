import { sanitizeGraph, type ComponentDef } from "../../features/calculator/domain/graph";
import {
  CALCULATOR_STAGES,
  calculatorStageAffectedByReset,
  nextMainlineStage,
} from "../../features/calculator/domain/stages";
import {
  evaluateCalculatorSubmission,
  mergeCustomComponents,
} from "../../features/calculator/lesson/judge";
import { publicCasesFor } from "../../features/calculator/lesson/publicCases";
import { DECODING_STAGES, nextDecodingStage } from "../../features/decoding/domain/stages";
import { generatePayload } from "../../features/decoding/domain/payload";
import { seedFor } from "../../features/decoding/domain/rng";
import { evaluateDecodingSubmission } from "../../features/decoding/lesson/judge";
import { sanitizeDraft as sanitizeDecoding } from "../../features/decoding/lesson/state";
import { evaluateImageSubmission } from "../../features/image-sampling/lesson/judge";
import { sanitizeDraft as sanitizeSampling } from "../../features/image-sampling/lesson/state";
import {
  IMAGE_SAMPLING_STAGES,
  getSamplingStage,
  nextSamplingStage,
} from "../../features/image-sampling/domain/stages";
import { publicGalleryFor as samplingGallery } from "../../features/image-sampling/domain/fixtures";
import { evaluateQuantSubmission } from "../../features/color-quantization/lesson/judge";
import { sanitizeDraft as sanitizeQuant } from "../../features/color-quantization/lesson/state";
import {
  COLOR_QUANT_STAGES,
  getQuantStage,
  nextQuantStage,
} from "../../features/color-quantization/domain/stages";
import { publicGalleryFor as quantGallery } from "../../features/color-quantization/domain/fixtures";
import { evaluateLunchShiftSubmission } from "../../features/lunch-shift/lesson/judge";
import { sanitizeLunchDraft } from "../../features/lunch-shift/lesson/state";
import { DINNER_SCENARIO } from "../../features/lunch-shift/domain/dinnerScenario";
import {
  LUNCH_STAGES,
  lunchStageAffectedByReset,
  lunchStageUnlocked,
  nextLunchStage,
} from "../../features/lunch-shift/domain/stages";
import { evaluateLogisticRegressionSubmission } from "../../features/logistic-regression/lesson/judge";
import { sanitizeLogisticRegressionDraft } from "../../features/logistic-regression/lesson/state";
import {
  LOGISTIC_REGRESSION_STAGES,
  nextLogisticRegressionStage,
} from "../../features/logistic-regression/domain/stages";
import type { TrainingSettings } from "../../features/logistic-regression/domain/protocol";
import { evaluateStatsStage } from "../../features/stats-foundations/lesson/judge";
import { sanitizeStatsFoundationsDraft } from "../../features/stats-foundations/domain/drafts";
import {
  STATS_FOUNDATIONS_STAGES,
  statsFoundationsStageUnlocked,
  nextStatsFoundationsStage,
} from "../../features/stats-foundations/domain/stages";
import type { LabId } from "../../shared/lab/labMetadata";
import type { JudgeProject, LabJudgeError } from "../../shared/lab/judging";
import { reconcileCalculatorProject, resetCalculatorLibrary } from "./resetCalculator";

export type LocalProject = JudgeProject & {
  drafts: Record<string, unknown>;
  draftRevisions: Record<string, number>;
  projectGeneration: number;
  runSummaries: Record<string, unknown>;
  trainedSettings?: TrainingSettings;
  fullAdderGuideAcknowledged?: boolean;
  lunchRulesVersion?: number;
  decodingRulesVersion?: number;
};

type Result = { passed: boolean; [key: string]: unknown };

export type LocalSpec = {
  stages: readonly { index: number }[];
  sanitize: (stage: number, body: Record<string, unknown>) => unknown;
  evaluate: (
    project: LocalProject,
    stage: number,
    body: Record<string, unknown>,
  ) => Result | LabJudgeError;
  next: (passed: number[]) => number;
  affected?: (from: number, stage: number) => boolean;
  extras?: (project: LocalProject) => Record<string, unknown>;
  /** Extra runSummaries keys mirrored alongside `s<stage>` on judge and cleared on reset. */
  summaryKeys?: Readonly<Partial<Record<number, string>>>;
  /** Optional load-time project reconciliation; returns notices if the project was mutated. */
  onLoad?: (project: LocalProject) => string[] | void;
  /** Versioned reconciliation before any operation, including stale writes from old tabs. */
  migrate?: (project: LocalProject) => string[] | void;
  /** Additional OCC check evaluated before committing a draft save. */
  hasSaveConflict?: (project: LocalProject, body: Record<string, unknown>) => boolean;
  /** Additional state updates applied atomically during a save. */
  onSave?: (project: LocalProject, stage: number, body: Record<string, unknown>) => void;
  /** Extra revision metadata merged into save responses. */
  saveMetadata?: (project: LocalProject, applied: boolean) => Record<string, unknown>;
  /** Additional state cleanup during stage/lab reset; may return user-facing notices. */
  onReset?: (project: LocalProject, affected: (stage: number) => boolean) => string[] | void;
  /** Marks a lab-owned onboarding guide as acknowledged. */
  onAcknowledgeGuide?: (project: LocalProject) => void;
};

function verdict(value: { result: Result } | LabJudgeError): Result | LabJudgeError {
  return "error" in value ? value : value.result;
}

export const localSpecs: Record<LabId, LocalSpec> = {
  calculator: {
    stages: CALCULATOR_STAGES,
    sanitize: (_stage, body) => sanitizeGraph(body.graph),
    onLoad: (project) => reconcileCalculatorProject(project),
    hasSaveConflict: (project, body) =>
      body.components !== undefined &&
      body.expectedComponentsRevision !== (project.draftRevisions.components ?? 0),
    onSave: (project, _stage, body) => {
      if (body.components === undefined) return;
      const originalLibrary = project.unlockedSubmodules;
      project.unlockedSubmodules = mergeCustomComponents(
        project.unlockedSubmodules as ComponentDef[],
        body.components,
      );
      project.draftRevisions.components = (project.draftRevisions.components ?? 0) + 1;
      reconcileCalculatorProject(project, originalLibrary);
    },
    saveMetadata: (project, applied) => ({
      componentsRevision: applied
        ? project.draftRevisions.components
        : (project.draftRevisions.components ?? 0),
    }),
    onReset: (project, affected) => resetCalculatorLibrary(project, affected),
    onAcknowledgeGuide: (project) => {
      project.fullAdderGuideAcknowledged = true;
    },
    evaluate: (project, stage, body) => {
      const evaluation = evaluateCalculatorSubmission(
        project,
        stage,
        body.graph,
        body.components,
        publicCasesFor(stage),
      );
      if ("error" in evaluation) return evaluation;
      const { graph, score, total, passed, testSummary } = evaluation;
      const unlockedComponent = passed ? evaluation.stage.unlocks : null;
      if (unlockedComponent) {
        project.unlockedSubmodules = [
          ...(project.unlockedSubmodules as ComponentDef[]).filter(
            (component) => component.name.toLowerCase() !== unlockedComponent.toLowerCase(),
          ),
          { name: unlockedComponent, graph },
        ];
        project.draftRevisions.components = (project.draftRevisions.components ?? 0) + 1;
      }
      return {
        score,
        total,
        passed,
        testSummary,
        unlockedComponent,
        componentsRevision: unlockedComponent ? project.draftRevisions.components : null,
        unlockedSubmodules: unlockedComponent ? project.unlockedSubmodules : null,
      };
    },
    next: nextMainlineStage,
    affected: calculatorStageAffectedByReset,
  },
  decoding: {
    stages: DECODING_STAGES,
    migrate: (project) => {
      if (project.decodingRulesVersion === 1) return;
      project.decodingRulesVersion = 1;
      project.passedStages = [1, 2, 3].filter((index) => project.passedStages.includes(index));
      project.currentStage = nextDecodingStage(project.passedStages);
      const drafts: Record<string, unknown> = {};
      const revisions: Record<string, number> = {};
      const summaries: Record<string, unknown> = {};
      for (const index of [1, 2, 3]) {
        const draft = project.drafts[index];
        if (draft !== undefined) {
          if (draft && typeof draft === "object" && !Array.isArray(draft)) {
            const retained = { ...draft } as Record<string, unknown>;
            delete retained.conceptAnswers;
            drafts[index] = retained;
          } else drafts[index] = draft;
        }
        if (project.draftRevisions[index] !== undefined)
          revisions[index] = project.draftRevisions[index];
        if (project.runSummaries?.[`s${index}`] !== undefined)
          summaries[`s${index}`] = project.runSummaries[`s${index}`];
      }
      project.drafts = drafts;
      project.draftRevisions = revisions;
      project.runSummaries = summaries;
      project.projectGeneration++;
      return ["解码工作台已升级：前 3 关记录已保留，第 4–6 关需按新线索重新鉴定。"];
    },
    sanitize: (stage, body) => sanitizeDecoding(body.draft, stage),
    evaluate: (project, stage, body) => verdict(evaluateDecodingSubmission(project, stage, body)),
    next: nextDecodingStage,
    extras: (project) => ({
      payloads: Object.fromEntries(
        DECODING_STAGES.map((stage) => [
          stage.index,
          generatePayload(stage, seedFor(project.userId, "decoding", stage.index)).payload,
        ]),
      ),
    }),
  },
  "image-sampling": {
    stages: IMAGE_SAMPLING_STAGES,
    sanitize: (_stage, body) => sanitizeSampling(body.draft),
    evaluate: (project, stage, body) =>
      verdict(
        evaluateImageSubmission(
          project,
          stage,
          body,
          body.code,
          samplingGallery(getSamplingStage(stage)!.category),
        ),
      ),
    next: nextSamplingStage,
  },
  "color-quantization": {
    stages: COLOR_QUANT_STAGES,
    sanitize: (_stage, body) => sanitizeQuant(body.draft),
    evaluate: (project, stage, body) =>
      verdict(
        evaluateQuantSubmission(
          project,
          stage,
          body,
          body.code,
          quantGallery(getQuantStage(stage)!.category),
        ),
      ),
    next: nextQuantStage,
  },
  "lunch-shift": {
    stages: LUNCH_STAGES,
    onLoad: (project) => {
      // Versioned independently from storage so even pass-only legacy progress is reset.
      if (project.lunchRulesVersion === 1) return;
      project.lunchRulesVersion = 1;
      const queue = project.drafts["3"];
      project.drafts = queue ? { "3": queue } : {};
      project.draftRevisions = {};
      project.passedStages = [];
      project.currentStage = 1;
      project.runSummaries = {};
      project.projectGeneration++;
      return ["餐馆已升级为快慢灶分流：旧午市记录已重置，排单代码已保留。"];
    },
    summaryKeys: { 1: "manual", 2: "intake", 3: "queue", 4: "final", 5: "compensate" },
    sanitize: (stage, body) => sanitizeLunchDraft(stage, body.draft),
    evaluate: (project, stage, body) =>
      verdict(evaluateLunchShiftSubmission(project, stage, body.draft, DINNER_SCENARIO)),
    next: nextLunchStage,
    affected: lunchStageAffectedByReset,
    extras: (project) => ({
      aiOrders: lunchStageUnlocked(project.passedStages, 4)
        ? DINNER_SCENARIO.orders.map(({ id, request }) => ({ id, request }))
        : null,
    }),
  },
  "logistic-regression": {
    stages: LOGISTIC_REGRESSION_STAGES,
    sanitize: (stage, body) => sanitizeLogisticRegressionDraft(stage, body.draft),
    onReset: (project, affected) => {
      if (affected(4)) delete project.trainedSettings;
    },
    evaluate: (project, stage, body) => {
      const outcome = verdict(
        evaluateLogisticRegressionSubmission(project, stage, body.draft, project.trainedSettings),
      );
      if (!("error" in outcome) && outcome.passed && outcome.trainedSettings) {
        project.trainedSettings = outcome.trainedSettings as LocalProject["trainedSettings"];
      }
      return outcome;
    },
    next: nextLogisticRegressionStage,
  },
  "stats-foundations": {
    stages: STATS_FOUNDATIONS_STAGES,
    sanitize: (stage, body) => sanitizeStatsFoundationsDraft(stage, body.draft),
    evaluate: (project, stage, body) => {
      if (!statsFoundationsStageUnlocked(stage, project.passedStages))
        return { error: "stage-locked", status: 409 };
      return {
        ...evaluateStatsStage(stage, sanitizeStatsFoundationsDraft(stage, body.draft)),
        stageIndex: stage,
        nextStage: nextStatsFoundationsStage(stage),
      };
    },
    next: (passed) =>
      STATS_FOUNDATIONS_STAGES.find((stage) => !passed.includes(stage.index))?.index ??
      STATS_FOUNDATIONS_STAGES.length + 1,
  },
};

export { mergeCustomComponents };
