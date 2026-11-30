import type { DatabaseSync } from "node:sqlite";
import type {
  LogisticRegressionJudgeResult,
  TrainingSettings,
} from "../../../src/features/logistic-regression/domain/protocol.ts";
import { nextLogisticRegressionStage } from "../../../src/features/logistic-regression/domain/stages.ts";
import { evaluateLogisticRegressionSubmission } from "../../../src/features/logistic-regression/lesson/judge.ts";
import { sanitizeTrainDraft } from "../../../src/features/logistic-regression/lesson/state.ts";
import { parseJsonColumn, withTransaction } from "../../db/client.ts";
import {
  advanceStage,
  insertSubmission,
  type LabJudgeError,
  type ProjectRow,
} from "../pipeline.ts";
import { judgeEvidence } from "../../knowledge.ts";

export function latestPassedTraining(
  db: DatabaseSync,
  projectId: string,
): TrainingSettings | undefined {
  const latest = db
    .prepare(
      `SELECT snapshot_graph AS snapshot FROM submissions
       WHERE project_id = ? AND lab_id = 'logistic-regression' AND stage_index = 3 AND passed = 1
       ORDER BY submitted_at DESC, rowid DESC LIMIT 1`,
    )
    .get(projectId) as { snapshot: string } | undefined;
  const snapshot = latest && parseJsonColumn<unknown>(latest.snapshot, null);
  if (!snapshot) return undefined;
  const { eta, epochs } = sanitizeTrainDraft(snapshot);
  return { eta, epochs };
}

export function judgeLogisticRegressionSubmission(
  db: DatabaseSync,
  project: ProjectRow<unknown>,
  stageIndex: number,
  rawDraft: unknown,
): LogisticRegressionJudgeResult | LabJudgeError {
  const evaluation = evaluateLogisticRegressionSubmission(
    project,
    stageIndex,
    rawDraft,
    latestPassedTraining(db, project.id),
  );
  if ("error" in evaluation) return evaluation;
  const { result, snapshot, score, total, passed } = evaluation;
  withTransaction(db, () => {
    result.submissionId = insertSubmission(db, {
      projectId: project.id,
      userId: project.userId,
      labId: project.labId,
      stageIndex,
      snapshot,
      score,
      total,
      passed,
      testSummary: result.testSummary,
      evidence: judgeEvidence(project.labId, stageIndex, result),
    });
    if (passed) {
      const progress = advanceStage(db, project, stageIndex, nextLogisticRegressionStage);
      result.passedStages = progress.passedStages;
      result.currentStage = progress.currentStage;
    }
  });

  return result;
}
