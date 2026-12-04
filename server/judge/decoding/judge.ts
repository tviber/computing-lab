import type { DatabaseSync } from "node:sqlite";
import type {
  DecodingDraft,
  DecodingJudgeResult,
} from "../../../src/features/decoding/domain/protocol.ts";
import { nextDecodingStage } from "../../../src/features/decoding/domain/stages.ts";
import { evaluateDecodingSubmission } from "../../../src/features/decoding/lesson/judge.ts";
import { judgeEvidence } from "../../knowledge.ts";
import { commitJudgeOutcome, type LabJudgeError, type ProjectRow } from "../pipeline.ts";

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
  const testSummary = { parts };
  return commitJudgeOutcome(db, project, stageIndex, {
    result,
    snapshot,
    score,
    total,
    passed,
    testSummary,
    evidence: judgeEvidence(project.labId, stageIndex, { passed, score, total, testSummary }),
    nextStage: nextDecodingStage,
  });
}
