/**
 * 《极限传图》 server judge.
 *
 * Wraps the shared lesson judge with the two things only the server may do: it
 * supplies the public-plus-hidden gallery, and it persists the submission row and
 * the stage advance inside one transaction. Every signal is recomputed here from
 * the gallery — the client never sends a verdict, only parameters.
 */

import type { DatabaseSync } from "node:sqlite";
import {
  getCodingStage,
  nextCodingStage,
} from "../../../src/features/image-coding/domain/stages.ts";
import type { ImageCodingJudgeResult } from "../../../src/features/image-coding/domain/protocol.ts";
import type { StageDraft } from "../../../src/features/image-coding/lesson/state.ts";
import { evaluateImageCodingSubmission } from "../../../src/features/image-coding/lesson/judge.ts";
import { withTransaction } from "../../db/client.ts";
import {
  advanceStage,
  insertSubmission,
  type LabJudgeError,
  type ProjectRow,
} from "../pipeline.ts";
import { judgeEvidence } from "../../knowledge.ts";
import { judgeGallery } from "./hiddenSet.ts";

/** The body keys each stage reads; stored as the submission snapshot. */
function snapshotOf(stageIndex: number, body: Record<string, unknown>): Record<string, unknown> {
  switch (stageIndex) {
    case 1:
      return { n: body.n };
    case 2:
      return { board: body.board };
    case 3:
      return { toners: body.toners };
    case 4:
      return { table: body.table };
    case 5:
      return { width: body.width, height: body.height, bits: body.bits };
    default:
      return {};
  }
}

/** A compact, JSON-safe summary for the submission row. */
function summaryOf(result: ImageCodingJudgeResult): Record<string, unknown> {
  return {
    kind: result.kind,
    identified: result.identified,
    total: result.total,
    accuracy: result.accuracy,
    requiredAccuracy: result.requiredAccuracy,
    budget: result.budget,
    collisions: result.collisions.slice(0, 6),
    signatureDiffs: result.forge?.signatureDiffs.length ?? null,
    editDistance: result.forge?.editDistance ?? null,
    tonersUsed: result.palette?.tonersUsed ?? null,
    overrides: result.palette?.overrides ?? null,
    transfer: result.budgetReport
      ? {
          width: result.budgetReport.width,
          height: result.budgetReport.height,
          bits: result.budgetReport.bits,
        }
      : null,
    error: null,
  };
}

/**
 * Judges one submission against the sixteen-card gallery.
 *
 * Returns a `LabJudgeError` for malformed or locked submissions and a full result
 * otherwise. A pass advances the project one stage; the submission row and the
 * progress update commit together, so a crash can never award progress without a
 * record of the work that earned it.
 */
export function judgeImageCoding(
  db: DatabaseSync,
  project: ProjectRow<StageDraft>,
  stageIndex: number,
  body: Record<string, unknown>,
  options?: { bypassLock?: boolean },
): ImageCodingJudgeResult | LabJudgeError {
  if (!getCodingStage(stageIndex)) return { error: "unknown-stage", status: 400 };
  const evaluation = evaluateImageCodingSubmission(
    project,
    stageIndex,
    body,
    judgeGallery(),
    options,
  );
  if ("error" in evaluation) return evaluation;
  const { result, score, total, passed } = evaluation;

  withTransaction(db, () => {
    result.submissionId = insertSubmission(db, {
      projectId: project.id,
      userId: project.userId,
      labId: project.labId,
      stageIndex,
      snapshot: snapshotOf(stageIndex, body),
      score,
      total,
      passed,
      testSummary: summaryOf(result),
      evidence: judgeEvidence(project.labId, stageIndex, result),
    });
    if (passed) {
      const progress = advanceStage(db, project, stageIndex, nextCodingStage);
      result.passedStages = progress.passedStages;
      result.currentStage = progress.currentStage;
    }
  });

  return result;
}
