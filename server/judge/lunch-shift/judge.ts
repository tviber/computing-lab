import { evaluateLunchShiftSubmission } from "../../../src/features/lunch-shift/lesson/judge.ts";
/** Persist authoritative deterministic replays of manual and Python table rules. */

import type { DatabaseSync } from "node:sqlite";
import type { LunchJudgeResult } from "../../../src/features/lunch-shift/domain/protocol.ts";
import {
  lunchStageUnlocked,
  nextLunchStage,
} from "../../../src/features/lunch-shift/domain/stages.ts";
import { withTransaction } from "../../db/client.ts";
import {
  advanceStage,
  insertSubmission,
  type LabJudgeError,
  type ProjectRow,
} from "../pipeline.ts";
import { judgeEvidence } from "../../knowledge.ts";
import { FINAL_PUBLIC_ORDERS, FINAL_SCENARIO } from "./hiddenSet.ts";

export function judgeLunchShiftSubmission(
  db: DatabaseSync,
  project: ProjectRow<unknown>,
  stageIndex: number,
  rawDraft: unknown,
  options?: { bypassLock?: boolean },
): LunchJudgeResult | LabJudgeError {
  const evaluation = evaluateLunchShiftSubmission(
    project,
    stageIndex,
    rawDraft,
    FINAL_SCENARIO,
    options,
  );
  if ("error" in evaluation) return evaluation;
  const { result, snapshot, score, total, passed } = evaluation;
  // Submission row + progress update commit together — a crash between
  // them would record a pass the student never got credit for.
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
      const progress = advanceStage(db, project, stageIndex, nextLunchStage);
      result.passedStages = progress.passedStages;
      result.currentStage = progress.currentStage;
    }
  });

  // A passing stage-3 run unlocks stage 4 mid-session (and staff always keep access) — ship its order
  // wording with the result so the page needs no reload (ids+text only).
  result.aiOrders =
    options?.bypassLock || lunchStageUnlocked(result.passedStages, 4) ? FINAL_PUBLIC_ORDERS : null;
  return result;
}
