import type { DatabaseSync } from "node:sqlite";
import type { LunchJudgeResult } from "../../../src/features/lunch-shift/domain/protocol.ts";
import {
  lunchStageUnlocked,
  nextLunchStage,
} from "../../../src/features/lunch-shift/domain/stages.ts";
import { evaluateLunchShiftSubmission } from "../../../src/features/lunch-shift/lesson/judge.ts";
import { judgeEvidence } from "../../knowledge.ts";
import { commitJudgeOutcome, type LabJudgeError, type ProjectRow } from "../pipeline.ts";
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
  commitJudgeOutcome(db, project, stageIndex, {
    result,
    snapshot,
    score,
    total,
    passed,
    testSummary: result.testSummary,
    evidence: judgeEvidence(project.labId, stageIndex, result),
    nextStage: nextLunchStage,
  });
  result.aiOrders =
    options?.bypassLock || lunchStageUnlocked(result.passedStages, 4) ? FINAL_PUBLIC_ORDERS : null;
  return result;
}
