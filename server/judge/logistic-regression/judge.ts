import type { DatabaseSync } from "node:sqlite";
import type {
  LogisticRegressionJudgeResult,
  TrainingSettings,
} from "../../../src/features/logistic-regression/domain/protocol.ts";
import { nextLogisticRegressionStage } from "../../../src/features/logistic-regression/domain/stages.ts";
import { evaluateLogisticRegressionSubmission } from "../../../src/features/logistic-regression/lesson/judge.ts";
import { sanitizeTrainDraft } from "../../../src/features/logistic-regression/lesson/state.ts";
import { parseJsonColumn } from "../../db/client.ts";
import { judgeEvidence } from "../../knowledge.ts";
import { commitJudgeOutcome, type LabJudgeError, type ProjectRow } from "../pipeline.ts";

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
  return commitJudgeOutcome(db, project, stageIndex, {
    result,
    snapshot,
    score,
    total,
    passed,
    testSummary: result.testSummary,
    evidence: judgeEvidence(project.labId, stageIndex, result),
    nextStage: nextLogisticRegressionStage,
  });
}
