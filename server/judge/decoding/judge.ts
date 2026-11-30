import { evaluateDecodingSubmission } from "../../../src/features/decoding/lesson/judge.ts";
/**
 * Decoding judge. The student submits data — the decoded artifact plus
 * optional controls and a code snapshot — never executable code. The server
 * re-derives this student's payload from (userId, labId, stageIndex), runs
 * the same reference decode the browser was told about only through its
 * payload, and compares. Details name the first mismatching position only:
 * enough to debug a decoder, not enough to leak the answer.
 */

import type { DatabaseSync } from "node:sqlite";
import type {
  DecodingDraft,
  DecodingJudgeResult,
} from "../../../src/features/decoding/domain/protocol.ts";
import { nextDecodingStage } from "../../../src/features/decoding/domain/stages.ts";
import { withTransaction } from "../../db/client.ts";
import {
  advanceStage,
  insertSubmission,
  type LabJudgeError,
  type ProjectRow,
} from "../pipeline.ts";
import { judgeEvidence } from "../../knowledge.ts";

/** Persist only the artifact adjudication; controls remain a teacher snapshot. */
export function judgeDecodingSubmission(
  db: DatabaseSync,
  project: ProjectRow<DecodingDraft>,
  stageIndex: number,
  body: {
    artifact?: unknown;
    code?: unknown;
    controls?: unknown;
    conceptAnswers?: Record<string, number>;
  },
  options?: { bypassLock?: boolean },
): DecodingJudgeResult | LabJudgeError {
  const evaluation = evaluateDecodingSubmission(project, stageIndex, body, options);
  if ("error" in evaluation) return evaluation;
  const { result, snapshot, score, total, passed, parts } = evaluation;
  // Submission row + progress update commit together.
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
      testSummary: { parts },
      evidence: judgeEvidence(project.labId, stageIndex, {
        passed,
        score,
        total,
        testSummary: { parts },
      }),
    });
    if (passed) {
      const progress = advanceStage(db, project, stageIndex, nextDecodingStage);
      result.passedStages = progress.passedStages;
      result.currentStage = progress.currentStage;
    }
  });

  return result;
}
